import { NextResponse } from "next/server";
import { isAuthorizedCron } from "@/lib/cron-auth";
import { fetchAllMatches } from "@/lib/football-api";
import { syncFixturesAbsoluteOverwrite } from "@/lib/fixture-sync";

/**
 * GET /api/sync (Authorization: Bearer CRON_SECRET)
 *
 * Full fixture sync: fetches the full Premier League season feed and
 * blindly overwrites local fixture rows with the latest API truth.
 */
export async function GET(request: Request) {
    if (!isAuthorizedCron(request)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const fixtures = await fetchAllMatches();
        console.log(`[sync] Fetched ${fixtures.length} matches`);

        const result = await syncFixturesAbsoluteOverwrite(fixtures);

        return NextResponse.json({
            success: true,
            ...result,
        });
    } catch (err) {
        console.error("[sync] Fatal error:", err);
        return NextResponse.json(
            { error: err instanceof Error ? err.message : "Unknown error" },
            { status: 500 },
        );
    }
}
