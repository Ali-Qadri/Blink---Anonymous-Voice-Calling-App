import { after } from "next/server";
import { json, route } from "@/lib/api/errors";
import { requireGuest } from "@/lib/auth/guest-session";
import { heartbeat, maybeSweep } from "@/lib/session/session-manager";

export const POST = route(async (req) => {
  const guest = await requireGuest(req);
  const status = await heartbeat(guest);
  after(maybeSweep);
  return json(status);
});
