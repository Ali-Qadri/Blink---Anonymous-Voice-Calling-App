import { describe, expect, it } from "vitest";
import { hashSecret, newSessionId, newSessionSecret, parseCredential } from "@/lib/auth/guest-session";
import { generatePublicId } from "@/lib/session/session-manager";
import { ApiError } from "@/lib/api/errors";
import { credentialSchema } from "@/lib/validation/schemas";

describe("public ID generation", () => {
  it("always produces six digits with no leading zero", () => {
    for (let i = 0; i < 20_000; i++) {
      expect(generatePublicId()).toMatch(/^[1-9]\d{5}$/);
    }
  });

  it("is well distributed (few repeats in a large sample)", () => {
    const ids = new Set(Array.from({ length: 5_000 }, generatePublicId));
    // 5k draws from 900k values: expected ~14 collisions.
    expect(ids.size).toBeGreaterThan(4_950);
  });
});

describe("session credentials", () => {
  it("creates credentials that match the wire format", () => {
    const cred = `${newSessionId()}.${newSessionSecret()}`;
    expect(credentialSchema.safeParse(cred).success).toBe(true);
    const { sessionId, secret } = parseCredential(cred);
    expect(sessionId).toHaveLength(32);
    expect(secret).toHaveLength(43);
  });

  it("never repeats secrets", () => {
    const s = new Set(Array.from({ length: 1000 }, newSessionSecret));
    expect(s.size).toBe(1000);
  });

  it("stores only a SHA-256 hash, never the secret", () => {
    const secret = newSessionSecret();
    const h = hashSecret(secret);
    expect(h).toMatch(/^[a-f0-9]{64}$/);
    expect(h).not.toContain(secret);
    expect(hashSecret(secret)).toBe(h);
  });

  it.each(["", "abc", "x".repeat(32) + ".short", `${"a".repeat(32)}.${"!".repeat(43)}`, "../../etc"])(
    "rejects malformed credential %j with 401",
    (bad) => {
      try {
        parseCredential(bad);
        expect.unreachable();
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        expect((err as ApiError).status).toBe(401);
      }
    },
  );
});
