import { json, parseBody, route } from "@/lib/api/errors";
import { requireGuest } from "@/lib/auth/guest-session";
import { respondToCall } from "@/lib/calls/call-service";
import { callRespondSchema } from "@/lib/validation/schemas";

export const POST = route(async (req) => {
  const guest = await requireGuest(req);
  const { requestId, accept } = await parseBody(req, callRespondSchema);
  return json(await respondToCall(guest, requestId, accept));
});
