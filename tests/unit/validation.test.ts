import { describe, expect, it } from "vitest";
import { callCancelSchema, callEndSchema, callRequestSchema, callRespondSchema, publicIdSchema } from "@/lib/validation/schemas";

describe("public ID validation", () => {
  it.each(["482913", "100000", "999999", " 735201 "])("accepts %j", (id) => {
    expect(publicIdSchema.safeParse(id).success).toBe(true);
  });
  it.each(["", "12345", "1234567", "012345", "abcdef", "48291a", "48 2913", "-12345"])("rejects %j", (id) => {
    expect(publicIdSchema.safeParse(id).success).toBe(false);
  });
});

describe("call payloads", () => {
  it("requires a well-formed request id and boolean accept", () => {
    expect(callRespondSchema.safeParse({ requestId: "a".repeat(32), accept: true }).success).toBe(true);
    expect(callRespondSchema.safeParse({ requestId: "a".repeat(32), accept: "yes" }).success).toBe(false);
    expect(callRespondSchema.safeParse({ requestId: "../x", accept: true }).success).toBe(false);
  });

  it("does not accept client-provided room names or session ids", () => {
    const parsed = callRequestSchema.parse({ publicId: "482913", roomName: "steal-me", sessionId: "x" });
    expect(parsed).toEqual({ publicId: "482913" });
  });

  it("defaults and restricts reasons", () => {
    expect(callCancelSchema.parse({ requestId: "b".repeat(32) }).reason).toBe("cancel");
    expect(callEndSchema.parse({}).reason).toBe("hangup");
    expect(callEndSchema.safeParse({ reason: "session_expired" }).success).toBe(false);
  });
});
