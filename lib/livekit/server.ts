import "server-only";
import { AccessToken, RoomServiceClient, TrackSource, WebhookReceiver } from "livekit-server-sdk";
import { ApiError } from "@/lib/api/errors";

function config() {
  const url = process.env.NEXT_PUBLIC_LIVEKIT_URL ?? process.env.LIVEKIT_URL;
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!url || !apiKey || !apiSecret) {
    throw new ApiError(503, "CONFIG_MISSING", "Voice service is not configured yet (LiveKit credentials are missing).");
  }
  return { url, apiKey, apiSecret };
}

export function livekitServerUrl(): string {
  return config().url;
}

function roomService(): RoomServiceClient {
  const { url, apiKey, apiSecret } = config();
  return new RoomServiceClient(url.replace(/^ws/, "http"), apiKey, apiSecret);
}

/** Create the private two-person room for an accepted call. */
export async function createCallRoom(roomName: string): Promise<void> {
  await roomService().createRoom({
    name: roomName,
    maxParticipants: 2,
    emptyTimeout: 60, // close if nobody joins within a minute
    departureTimeout: 20, // close shortly after both leave
  });
}

/** Force-close a room, disconnecting anyone still inside. Errors are ignored. */
export async function closeCallRoom(roomName: string): Promise<void> {
  try {
    await roomService().deleteRoom(roomName);
  } catch {
    // Room may already be gone.
  }
}

/**
 * Short-lived token restricted to one room and to publishing microphone audio
 * only. The identity is the public ID, which the peer already knows, so no
 * internal identifiers leak through LiveKit.
 */
export async function createParticipantToken(roomName: string, publicId: string): Promise<string> {
  const { apiKey, apiSecret } = config();
  const at = new AccessToken(apiKey, apiSecret, { identity: publicId, name: publicId, ttl: "10m" });
  at.addGrant({
    room: roomName,
    roomJoin: true,
    roomCreate: false,
    roomList: false,
    roomAdmin: false,
    canPublish: true,
    canPublishSources: [TrackSource.MICROPHONE],
    canSubscribe: true,
    canPublishData: false,
    canUpdateOwnMetadata: false,
  });
  return at.toJwt();
}

export function webhookReceiver(): WebhookReceiver {
  const { apiKey, apiSecret } = config();
  return new WebhookReceiver(apiKey, apiSecret);
}
