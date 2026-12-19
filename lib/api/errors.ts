import { unstable_rethrow } from "next/navigation";
import type { ApiErrorBody, ErrorCode } from "@/lib/types";
import type { z } from "zod";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    const body: ApiErrorBody = { error: { code: err.code, message: err.message } };
    const headers: Record<string, string> = { "Cache-Control": "no-store" };
    if (err.status === 429) headers["Retry-After"] = "60";
    return Response.json(body, { status: err.status, headers });
  }
  console.error("[blink] unhandled error", err);
  const body: ApiErrorBody = {
    error: { code: "INTERNAL", message: "Something went wrong on our side. Please try again." },
  };
  return Response.json(body, { status: 500, headers: { "Cache-Control": "no-store" } });
}

export function json<T>(data: T, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

/** Parse a JSON body against a schema, throwing a 400 ApiError on failure. */
export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.output<S>> {
  let raw: unknown = {};
  const text = await req.text();
  if (text.length > 4096) throw new ApiError(413, "INVALID_INPUT", "Request body too large.");
  if (text) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new ApiError(400, "INVALID_INPUT", "Request body must be JSON.");
    }
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    const isIdField = first?.path[0] === "publicId";
    throw new ApiError(
      400,
      isIdField ? "INVALID_ID" : "INVALID_INPUT",
      first?.message ?? "Invalid request.",
    );
  }
  return result.data;
}

/** Wrap a route handler so every thrown error becomes a structured JSON response. */
export function route(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    try {
      return await fn(req);
    } catch (err) {
      unstable_rethrow(err); // let Next.js handle its own control-flow errors
      return errorResponse(err);
    }
  };
}
