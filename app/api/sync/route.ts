import { runFixtureSync } from "@/lib/run-fixture-sync";

export const dynamic = "force-dynamic";

/** GET /api/sync - called daily by Vercel Cron. */
export async function GET() {
    return runFixtureSync();
}
