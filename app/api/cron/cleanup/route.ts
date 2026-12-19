import { timingSafeEqual } from "node:crypto";
import { ApiError, json, route } from "@/lib/api/errors";
import { sweepExpiredSessions } from "@/lib/session/session-manager";

/**
 * Backstop cleanup for Vercel Cron (see vercel.json). Vercel sends
 * "Authorization: Bearer $CRON_SECRET" automatically when CRON_SECRET is set.
 */
export const GET = route(async (req) => {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret ?? ""}`);
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new ApiError(401, "UNAUTHORIZED", "Unauthorized.");
  }
  let removed = 0;
  for (let i = 0; i < 20; i++) {
    const n = await sweepExpiredSessions(50);
    removed += n;
    if (n < 50) break;
  }
  return json({ removed });
});
