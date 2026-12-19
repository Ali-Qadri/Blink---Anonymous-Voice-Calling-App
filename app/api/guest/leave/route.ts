import { ApiError, json, parseBody, route } from "@/lib/api/errors";
import { assertSameOrigin } from "@/lib/api/request";
import { authenticateCredential, SESSION_HEADER, verifyFirebaseUser } from "@/lib/auth/guest-session";
import { leave } from "@/lib/session/session-manager";
import { leaveSchema } from "@/lib/validation/schemas";

/**
 * Called by the "End session" button (with full auth headers) and by
 * navigator.sendBeacon on pagehide. Beacons cannot carry headers, so they send
 * the session credential in the body; the 256-bit secret alone authorises it.
 */
export const POST = route(async (req) => {
  assertSameOrigin(req);
  const body = await parseBody(req, leaveSchema);
  const headerCredential = req.headers.get(SESSION_HEADER);
  let guest;
  if (headerCredential) {
    const uid = await verifyFirebaseUser(req);
    guest = await authenticateCredential(headerCredential, uid);
  } else if (body.credential) {
    guest = await authenticateCredential(body.credential);
  } else {
    throw new ApiError(401, "UNAUTHORIZED", "Missing session credential.");
  }
  await leave(guest, body.mode);
  return json({ ok: true });
});
