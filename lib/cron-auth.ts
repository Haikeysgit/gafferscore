import crypto from "crypto";

function matches(candidate: string, secret: string | undefined): boolean {
    if (!candidate || !secret) return false;
    // Hash both sides so the comparison is constant-time at any length.
    const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
    return crypto.timingSafeEqual(digest(candidate), digest(secret));
}

/**
 * Guard for scheduled jobs. The key travels in the Authorization header only,
 * because URLs end up in logs, browser history and config files.
 *
 * CRON_SECRET is what Vercel Cron sends; SYNC_SECRET is used by GitHub Actions
 * and the in-process score sync.
 */
export function isAuthorizedCron(request: Request): boolean {
    const header = request.headers.get("authorization") ?? "";
    const key = header.startsWith("Bearer ") ? header.slice(7) : "";
    return matches(key, process.env.CRON_SECRET) || matches(key, process.env.SYNC_SECRET);
}
