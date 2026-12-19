import type { SignalCall } from "@/lib/types";

/** Human-readable notice for a call that just reached a terminal state, from this guest's point of view. */
export function terminalMessage(call: SignalCall): { tone: "info" | "error"; text: string } | null {
  const peer = call.peerPublicId;
  const caller = call.role === "caller";
  switch (call.status) {
    case "rejected":
      return caller ? { tone: "info", text: `${peer} declined your call.` } : null;
    case "expired":
      return caller
        ? { tone: "info", text: `No answer from ${peer}.` }
        : { tone: "info", text: `Missed call from ${peer}.` };
    case "cancelled":
      if (call.reason === "peer_left") {
        return caller
          ? { tone: "info", text: `${peer} is no longer available.` }
          : { tone: "info", text: `${peer} left before you answered.` };
      }
      return caller ? null : { tone: "info", text: `${peer} cancelled the call.` };
    case "ended":
      switch (call.reason) {
        case "peer_left":
          return { tone: "info", text: `The call with ${peer} ended because a participant left.` };
        case "disconnected":
          return { tone: "error", text: "The call was disconnected. Check your connection and try again." };
        case "no_peer":
          return { tone: "error", text: `Couldn't connect to ${peer}. The call was ended.` };
        case "livekit_failed":
          return { tone: "error", text: "We couldn't connect the voice channel. Please try again." };
        case "session_expired":
          return { tone: "info", text: `${peer}'s session expired.` };
        default:
          return { tone: "info", text: `Call with ${peer} ended.` };
      }
    default:
      return null;
  }
}
