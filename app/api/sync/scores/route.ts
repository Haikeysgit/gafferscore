import { runFixtureSync } from "@/lib/run-fixture-sync";

export const dynamic = "force-dynamic";

/** GET /api/sync/scores - called every 15 minutes by GitHub Actions. */
export async function GET() {
    return runFixtureSync();
}
