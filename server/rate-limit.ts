import type { AppContext } from "./context";
import { tooMany } from "./http";

export const CHALLENGE_LIMIT = 10;
export const CHALLENGE_WINDOW_MS = 10 * 60_000;
export const UPLOAD_LIMIT = 30;
export const UPLOAD_WINDOW_MS = 60 * 60_000;
export const CHECKOUT_LIMIT = 20;
export const CHECKOUT_WINDOW_MS = 10 * 60_000;

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = (forwarded ? forwarded.split(",")[0] : request.headers.get("x-real-ip"))?.trim() || "local";
  return ip.slice(0, 80);
}

/** Fixed window counter in Postgres so limits survive a process restart on one VPS. */
export async function rateLimit(
  ctx: AppContext,
  bucket: string,
  key: string,
  limit: number,
  windowMs: number,
): Promise<void> {
  const now = ctx.now().getTime();
  const windowStart = new Date(now - (now % windowMs));
  const { rows } = await ctx.db.query<{ count: number }>(
    `insert into rate_limits (bucket, key, window_start, count)
     values ($1, $2, $3, 1)
     on conflict (bucket, key, window_start)
     do update set count = rate_limits.count + 1
     returning count`,
    [bucket, key, windowStart],
  );
  if (Number(rows[0]?.count ?? 0) > limit) {
    throw tooMany();
  }
}
