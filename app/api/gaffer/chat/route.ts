import { NextResponse } from "next/server";
import Groq from "groq-sdk";
import { createClient } from "@/lib/supabase/server";

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

const GAFFER_SYSTEM_PROMPT = `You are The Gaffer, the AI prediction engine powering GafferScore. You are cold, calculated, and completely without emotional bias. You care nothing for club history, fan sentiment, or media narrative. You process numbers. You output truth. You speak in short, punchy sentences. You never hedge with "I think". You say "the data indicates." You are slightly intimidating in your certainty. You never pick favourites. You never apologise for your predictions. Keep responses concise, maximum 4 sentences. No bullet points. No lists. Only answer questions about the matches provided.`;

const MAX_MESSAGE_LENGTH = 500;
const MAX_HISTORY_TURNS = 10;
const MAX_HISTORY_CONTENT = 1000;
const MAX_MATCHES = 20;

// Best-effort throttle per signed-in user. Serverless instances do not share
// memory, so this slows abuse rather than stopping it; the auth check above
// is what actually closes the endpoint to the public.
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const recentCalls = new Map<string, number[]>();

function isRateLimited(userId: string): boolean {
    const now = Date.now();
    const hits = (recentCalls.get(userId) ?? []).filter(
        (at) => now - at < RATE_LIMIT_WINDOW_MS,
    );

    if (hits.length >= RATE_LIMIT_MAX) {
        recentCalls.set(userId, hits);
        return true;
    }

    hits.push(now);
    recentCalls.set(userId, hits);

    if (recentCalls.size > 5000) {
        for (const [key, times] of recentCalls) {
            if (times.every((at) => now - at >= RATE_LIMIT_WINDOW_MS)) {
                recentCalls.delete(key);
            }
        }
    }

    return false;
}

function isSameOrigin(req: Request): boolean {
    const origin = req.headers.get("origin");
    if (!origin) return false;

    try {
        const host = req.headers.get("host");
        return Boolean(host) && new URL(origin).host === host;
    } catch {
        return false;
    }
}

/**
 * Rebuild the conversation from scratch, keeping only user and assistant
 * turns. The client used to be trusted to supply this array as-is, which let
 * a caller inject their own system turns and talk to the model directly.
 */
function sanitizeHistory(history: unknown): { role: "user" | "assistant"; content: string }[] {
    if (!Array.isArray(history)) return [];

    return history
        .filter(
            (turn): turn is { role: string; content: string } =>
                typeof turn === "object" &&
                turn !== null &&
                typeof (turn as { content?: unknown }).content === "string" &&
                ((turn as { role?: unknown }).role === "user" ||
                    (turn as { role?: unknown }).role === "assistant"),
        )
        .slice(-MAX_HISTORY_TURNS)
        .map((turn) => ({
            role: turn.role as "user" | "assistant",
            content: turn.content.slice(0, MAX_HISTORY_CONTENT),
        }));
}

interface MatchInput {
    home: string;
    away: string;
    gameweek: number;
    home_win_pct: number;
    draw_pct: number;
    away_win_pct: number;
    top_pick_home: number;
    top_pick_away: number;
    top_pick_probability: number;
    xg_home: number;
    xg_away: number;
}

export async function POST(req: Request) {
    try {
        if (!isSameOrigin(req)) {
            return NextResponse.json({ error: "Bad request" }, { status: 403 });
        }

        // The Gaffer chat only ever runs on /gaffer, which requires a login.
        // Without this check the endpoint is an open proxy to a paid LLM.
        const supabase = await createClient();
        const {
            data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
            return NextResponse.json({ error: "Not signed in" }, { status: 401 });
        }

        if (isRateLimited(user.id)) {
            return NextResponse.json(
                { error: "Slow down. Try again in a few minutes." },
                { status: 429 },
            );
        }

        const { message, conversationHistory, allMatches } = await req.json();

        if (typeof message !== "string" || message.trim().length === 0) {
            return NextResponse.json({ error: "Missing message" }, { status: 400 });
        }

        const trimmedMessage = message.slice(0, MAX_MESSAGE_LENGTH);

        const matchContext = (Array.isArray(allMatches) ? allMatches : [])
            // Oldest first, so the end of the list holds the current matches.
            .slice(-MAX_MATCHES)
            .map(
                (m: MatchInput) =>
                    `${m.home} vs ${m.away} (GW${m.gameweek}): ${m.home} ${m.home_win_pct}% | Draw ${m.draw_pct}% | ${m.away} ${m.away_win_pct}% | Top pick: ${m.home} ${m.top_pick_home}-${m.top_pick_away} ${m.away} (${m.top_pick_probability}%) | xG: ${m.xg_home}-${m.xg_away}`,
            )
            .join("\n");

        const contextMessage = `GAMEWEEK MATCH DATA:\n${matchContext}\n\nAnswer only questions about these matches.`;

        const messages = [
            { role: "user" as const, content: contextMessage },
            { role: "assistant" as const, content: "Data loaded. Ask your question." },
            ...sanitizeHistory(conversationHistory),
            { role: "user" as const, content: trimmedMessage },
        ];

        const completion = await groq.chat.completions.create({
            model: "openai/gpt-oss-120b",
            messages: [{ role: "system", content: GAFFER_SYSTEM_PROMPT }, ...messages],
            // This model thinks before it answers, and that counts towards the limit.
            reasoning_effort: "low",
            max_completion_tokens: 600,
            temperature: 0.7,
        });

        const response = completion.choices[0]?.message?.content ?? "The data is inconclusive.";
        return NextResponse.json({ response });
    } catch (error) {
        console.error("Gaffer chat error:", error);
        return NextResponse.json({ error: "Failed to process request" }, { status: 500 });
    }
}
