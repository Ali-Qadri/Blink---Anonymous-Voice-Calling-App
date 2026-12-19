import { json, route } from "@/lib/api/errors";
import { requireGuest } from "@/lib/auth/guest-session";
import { getStatus } from "@/lib/session/session-manager";

export const GET = route(async (req) => {
  const guest = await requireGuest(req);
  return json(await getStatus(guest));
});
