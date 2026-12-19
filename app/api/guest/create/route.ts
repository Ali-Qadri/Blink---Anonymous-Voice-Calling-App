import { json, route } from "@/lib/api/errors";
import { assertSameOrigin, clientIp } from "@/lib/api/request";
import { verifyFirebaseUser } from "@/lib/auth/guest-session";
import { createGuestSession } from "@/lib/session/session-manager";

export const POST = route(async (req) => {
  assertSameOrigin(req);
  const uid = await verifyFirebaseUser(req);
  const result = await createGuestSession(uid, clientIp(req));
  return json(result, 201);
});
