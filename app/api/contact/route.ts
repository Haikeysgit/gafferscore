import { Resend } from 'resend';
import { NextResponse } from 'next/server';

const resend = new Resend(process.env.RESEND_API_KEY);

// The form is CLOSED unless this is explicitly set to "true" in the hosting
// environment. Default-closed, so the endpoint stops accepting traffic the
// moment this deploys without needing any dashboard change.
const FORM_OPEN = process.env.CONTACT_FORM_ENABLED === 'true';

const MAX_MESSAGE_LENGTH = 2000;
const MAX_EMAIL_LENGTH = 254;

// Best-effort throttle. Serverless instances do not share memory, so this
// slows an abuser down rather than stopping them outright; the real limits
// are the kill switch above and the honeypot below.
const RATE_LIMIT_MAX = 3;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const recentSubmissions = new Map<string, number[]>();

/**
 * Escape text before it goes anywhere near the email HTML.
 * Without this, anything submitted is rendered as live markup in the
 * recipient's mail client.
 */
function escapeHtml(input: string): string {
    return input
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function clientIp(request: Request): string {
    const forwarded = request.headers.get('x-forwarded-for');
    if (forwarded) return forwarded.split(',')[0].trim();
    return request.headers.get('x-real-ip') ?? 'unknown';
}

function isRateLimited(ip: string): boolean {
    const now = Date.now();
    const hits = (recentSubmissions.get(ip) ?? []).filter(
        (at) => now - at < RATE_LIMIT_WINDOW_MS,
    );

    if (hits.length >= RATE_LIMIT_MAX) {
        recentSubmissions.set(ip, hits);
        return true;
    }

    hits.push(now);
    recentSubmissions.set(ip, hits);

    // Keep the map from growing without bound on a long-lived instance.
    if (recentSubmissions.size > 5000) {
        for (const [key, times] of recentSubmissions) {
            if (times.every((at) => now - at >= RATE_LIMIT_WINDOW_MS)) {
                recentSubmissions.delete(key);
            }
        }
    }

    return false;
}

/** Only accept posts that came from our own pages. */
function isSameOrigin(request: Request): boolean {
    const origin = request.headers.get('origin');
    if (!origin) return false;

    try {
        const host = request.headers.get('host');
        return Boolean(host) && new URL(origin).host === host;
    } catch {
        return false;
    }
}

export async function POST(request: Request) {
    if (!FORM_OPEN) {
        return NextResponse.json(
            { error: 'The feedback form is currently closed.' },
            { status: 503 },
        );
    }

    try {
        if (!isSameOrigin(request)) {
            return NextResponse.json({ error: 'Bad request' }, { status: 403 });
        }

        const ip = clientIp(request);
        if (isRateLimited(ip)) {
            return NextResponse.json(
                { error: 'Too many messages. Please try again later.' },
                { status: 429 },
            );
        }

        const body = await request.json();
        const { message, email, website } = body ?? {};

        // Honeypot: a real person never sees or fills this field.
        if (typeof website === 'string' && website.trim().length > 0) {
            return NextResponse.json({ success: true });
        }

        if (typeof message !== 'string' || message.trim().length === 0) {
            return NextResponse.json({ error: 'Message is required' }, { status: 400 });
        }

        if (message.length > MAX_MESSAGE_LENGTH) {
            return NextResponse.json(
                { error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.` },
                { status: 400 },
            );
        }

        const providedEmail = typeof email === 'string' ? email.trim() : '';
        if (providedEmail.length > MAX_EMAIL_LENGTH) {
            return NextResponse.json({ error: 'Email is too long.' }, { status: 400 });
        }
        if (providedEmail.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(providedEmail)) {
            return NextResponse.json({ error: 'That email does not look valid.' }, { status: 400 });
        }

        const safeMessage = escapeHtml(message.trim()).replace(/\n/g, '<br/>');
        const safeEmail = providedEmail ? escapeHtml(providedEmail) : 'Not provided';

        const { data, error } = await resend.emails.send({
            from: 'GafferScore <onboarding@resend.dev>',
            to: 'haikeysfpl@gmail.com',
            subject: 'New Feedback from GafferScore',
            html: `
        <h2>New Feedback Received</h2>
        <p><strong>Message:</strong></p>
        <p>${safeMessage}</p>
        <br/>
        <p><strong>User Email (optional):</strong> ${safeEmail}</p>
      `,
        });

        if (error) {
            console.error('Resend error:', error);
            return NextResponse.json({ error: 'Failed to send message' }, { status: 500 });
        }

        return NextResponse.json({ success: true, data });
    } catch (err) {
        console.error('Contact API error:', err);
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
}
