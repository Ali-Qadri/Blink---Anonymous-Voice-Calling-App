import { json, route } from "@/lib/api/errors";
import { requireGuest } from "@/lib/auth/guest-session";
import { issueCallToken } from "@/lib/calls/call-service";

/** The room is derived from the caller's own session server-side; clients never name it. */
export const POST = route(async (req) => {
  const guest = await requireGuest(req);
  return json(await issueCallToken(guest));
});
