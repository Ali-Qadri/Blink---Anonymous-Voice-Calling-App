import { json, parseBody, route } from "@/lib/api/errors";
import { requireGuest } from "@/lib/auth/guest-session";
import { endCall } from "@/lib/calls/call-service";
import { callEndSchema } from "@/lib/validation/schemas";

export const POST = route(async (req) => {
  const guest = await requireGuest(req);
  const { reason } = await parseBody(req, callEndSchema);
  return json(await endCall(guest, reason));
});
