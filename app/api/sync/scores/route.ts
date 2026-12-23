import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { fetchRollingWindowMatches } from "@/lib/football-api";
import { syncFixturesAbsoluteOverwrite } from "@/lib/fixture-sync";

/**
 * GET /api/sync/scores (Authorization: Bearer SYNC_SECRET)
 *
 * High-frequency sync with a rolling Yesterday/Today/Tomorrow lookback.
 * This catches late score corrections and next-day postponement updates
 * without pulling the full-season feed on every fast sync.
 */
export async function GET(request: Request) {
    if (!isAuthorizedCron(request)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const fixtures = await fetchRollingWindowMatches();
        console.log(`[scores] Fetched ${fixtures.length} matches in rolling lookback window`);

        const result = await syncFixturesAbsoluteOverwrite(fixtures);

        return NextResponse.json({
            success: true,
            ...result,
        });
    } catch (err) {
        console.error("[scores] Fatal error:", err);
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Unknown error" },
            { status: 500 },
        );
    }
}
