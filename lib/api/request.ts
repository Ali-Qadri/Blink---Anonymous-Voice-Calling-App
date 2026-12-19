import "server-only";
import { ApiError } from "@/lib/api/errors";

/**
 * Reject cross-site requests. Browsers always send Origin on POST (including
 * sendBeacon), so a mismatching Origin means another site is calling the API.
 * Additional origins (e.g. preview deployments) can be allowed via ALLOWED_ORIGINS.
 */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get("origin");
  if (!origin) {
    // Non-browser clients and same-origin GETs may omit Origin. Credentials are
    // still required for every privileged route, so this is not an auth bypass.
    if (req.method === "GET") return;
    const secFetchSite = req.headers.get("sec-fetch-site");
    if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
      throw new ApiError(403, "FORBIDDEN_ORIGIN", "Cross-site requests are not allowed.");
    }
    return;
  }
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const allowed = new Set(
    (process.env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  );
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError(403, "FORBIDDEN_ORIGIN", "Invalid origin.");
  }
  if (originHost === host || allowed.has(origin)) return;
  throw new ApiError(403, "FORBIDDEN_ORIGIN", "Cross-site requests are not allowed.");
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}
