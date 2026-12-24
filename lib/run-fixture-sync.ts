import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { fetchAllMatches } from "@/lib/football-api";
import { syncFixturesAbsoluteOverwrite } from "@/lib/fixture-sync";

const INTERVAL_MS = 10 * 60 * 1000;

// The time slot is part of the cache key, so the first caller in each slot
// does the work and everyone else gets that result. Failures are returned
// rather than thrown so they are held for the slot too, which protects the
// football-data.org request allowance.
const syncOncePerSlot = unstable_cache(
    async (slot: number) => {
        try {
            const fixtures = await fetchAllMatches();
            const result = await syncFixturesAbsoluteOverwrite(fixtures);
            console.log(`[sync] Slot ${slot}: ${fixtures.length} matches`);
            return { success: true, syncedAt: new Date().toISOString(), ...result };
        } catch (err) {
            console.error("[sync] Failed:", err);
            return { success: false };
        }
    },
    ["fixture-sync"],
    { revalidate: INTERVAL_MS / 1000 },
);

/**
 * Refresh fixtures and scores from the official feed.
 *
 * Needs no key: callers supply nothing, and all it can do is copy official
 * results, at most once every ten minutes.
 */
export async function runFixtureSync() {
    const result = await syncOncePerSlot(Math.floor(Date.now() / INTERVAL_MS));
    return NextResponse.json(result, { status: result.success ? 200 : 502 });
}
