import { json, parseBody, route } from "@/lib/api/errors";
import { clientIp } from "@/lib/api/request";
import { requireGuest } from "@/lib/auth/guest-session";
import { requestCall } from "@/lib/calls/call-service";
import { callRequestSchema } from "@/lib/validation/schemas";

export const POST = route(async (req) => {
  const guest = await requireGuest(req);
  const { publicId } = await parseBody(req, callRequestSchema);
  return json(await requestCall(guest, publicId, clientIp(req)), 201);
});
