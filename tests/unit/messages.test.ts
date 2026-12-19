import { describe, expect, it } from "vitest";
import { terminalMessage } from "@/lib/client/messages";
import type { SignalCall } from "@/lib/types";

const base: SignalCall = {
  requestId: "r",
  role: "caller",
  peerPublicId: "735201",
  status: "ringing",
  activeCallId: null,
  expiresAtMs: 0,
  reason: null,
  updatedAtMs: 0,
};

describe("terminal call messages", () => {
  it("tells the caller about a decline", () => {
    expect(terminalMessage({ ...base, status: "rejected" })?.text).toBe("735201 declined your call.");
  });
  it("tells the caller there was no answer, and the receiver about a missed call", () => {
    expect(terminalMessage({ ...base, status: "expired" })?.text).toBe("No answer from 735201.");
    expect(terminalMessage({ ...base, role: "receiver", status: "expired" })?.text).toBe("Missed call from 735201.");
  });
  it("tells the receiver the caller cancelled", () => {
    expect(terminalMessage({ ...base, role: "receiver", status: "cancelled" })?.text).toBe("735201 cancelled the call.");
    expect(terminalMessage({ ...base, status: "cancelled" })).toBeNull();
  });
  it("explains unexpected disconnections", () => {
    expect(terminalMessage({ ...base, status: "ended", reason: "disconnected" })?.tone).toBe("error");
    expect(terminalMessage({ ...base, status: "ended", reason: "peer_left" })?.text).toContain("left");
  });
  it("has nothing to say while ringing or accepted", () => {
    expect(terminalMessage(base)).toBeNull();
    expect(terminalMessage({ ...base, status: "accepted" })).toBeNull();
  });
});
