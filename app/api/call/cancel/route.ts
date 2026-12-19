import { json, parseBody, route } from "@/lib/api/errors";
import { requireGuest } from "@/lib/auth/guest-session";
import { cancelCall } from "@/lib/calls/call-service";
import { callCancelSchema } from "@/lib/validation/schemas";

export const POST = route(async (req) => {
  const guest = await requireGuest(req);
  const { requestId, reason } = await parseBody(req, callCancelSchema);
  return json(await cancelCall(guest, requestId, reason));
});
