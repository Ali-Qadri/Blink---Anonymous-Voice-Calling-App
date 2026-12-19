"use client";

import { BlinkError } from "./api";

/** Ask for microphone access up front so failures are explained before a call starts. */
export async function ensureMicrophone(): Promise<void> {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    throw new BlinkError("MIC_UNAVAILABLE", "Voice calls need a secure (HTTPS) connection and a browser with microphone support.");
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
  } catch (err) {
    const name = (err as DOMException)?.name;
    if (name === "NotAllowedError" || name === "SecurityError") {
      throw new BlinkError("MIC_DENIED", "Microphone access is blocked. Allow it in your browser's site settings, then try again.");
    }
    if (name === "NotFoundError" || name === "OverconstrainedError") {
      throw new BlinkError("MIC_NOT_FOUND", "No microphone was found. Connect one and try again.");
    }
    if (name === "NotReadableError") {
      throw new BlinkError("MIC_UNAVAILABLE", "Your microphone is being used by another app. Close it and try again.");
    }
    throw new BlinkError("MIC_UNAVAILABLE", "We couldn't access your microphone.");
  }
}
