import { z } from "zod";

export const publicIdSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, "Enter a valid six-digit ID.");

/** "<sessionId>.<secret>": 32 hex chars, a dot, 43 base64url chars. */
export const credentialSchema = z
  .string()
  .regex(/^[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/, "Malformed session credential.");

export const docIdSchema = z.string().regex(/^[a-f0-9]{32}$/, "Malformed identifier.");

export const callRequestSchema = z.object({ publicId: publicIdSchema });

export const callRespondSchema = z.object({
  requestId: docIdSchema,
  accept: z.boolean(),
});

export const callCancelSchema = z.object({
  requestId: docIdSchema,
  reason: z.enum(["cancel", "timeout"]).default("cancel"),
});

export const callEndSchema = z.object({
  reason: z.enum(["hangup", "peer_left", "disconnected", "no_peer", "livekit_failed"]).default("hangup"),
});

export const leaveSchema = z.object({
  credential: credentialSchema.optional(),
  mode: z.enum(["pagehide", "end"]).default("end"),
});
