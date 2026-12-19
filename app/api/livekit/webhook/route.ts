import { ApiError, json, route } from "@/lib/api/errors";
import { endCallByRoom } from "@/lib/calls/call-service";
import { webhookReceiver } from "@/lib/livekit/server";

/**
 * Optional LiveKit webhook (configure in LiveKit Cloud → Settings → Webhooks).
 * Ends a call server-side as soon as a participant leaves its room, even if the
 * remaining client never reports it. Requests are verified with the API secret.
 */
export const POST = route(async (req) => {
  const body = await req.text();
  let event;
  try {
    event = await webhookReceiver().receive(body, req.headers.get("authorization") ?? undefined);
  } catch {
    throw new ApiError(401, "UNAUTHORIZED", "Invalid webhook signature.");
  }
  const roomName = event.room?.name;
  if (roomName?.startsWith("blink-") && (event.event === "participant_left" || event.event === "room_finished")) {
    await endCallByRoom(roomName, "peer_left");
  }
  return json({ ok: true });
});
