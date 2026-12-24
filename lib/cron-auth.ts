import crypto from "crypto";

// An earlier key was short and ended up in this public repository. Anything
// below this length is refused, so that key no longer opens anything.
const MIN_SECRET_LENGTH = 32;

/** Guard for the reminder job. The key travels in the Authorization header only. */
export function isAuthorizedCron(request: Request): boolean {
    const secret = process.env.SYNC_SECRET ?? "";
    if (secret.length < MIN_SECRET_LENGTH) return false;

    const header = request.headers.get("authorization") ?? "";
    const key = header.startsWith("Bearer ") ? header.slice(7) : "";
    // Hash both sides so the comparison is constant-time at any length.
    const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
    return crypto.timingSafeEqual(digest(key), digest(secret));
}
