"use client";

import { useEffect } from "react";

/**
 * Subtle synthesized ring using Web Audio (no audio files). "incoming" plays a
 * soft two-note chime; "outgoing" plays a quiet ringback tone.
 */
export function useRingtone(kind: "incoming" | "outgoing" | null) {
  useEffect(() => {
    if (!kind) return;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tone = (freq: number, at: number, dur: number, gain: number) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0, ctx.currentTime + at);
      g.gain.linearRampToValueAtTime(gain, ctx.currentTime + at + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + dur);
      osc.connect(g).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + dur + 0.05);
    };
    const play = () => {
      if (kind === "incoming") {
        tone(880, 0, 0.35, 0.06);
        tone(660, 0.4, 0.45, 0.06);
      } else {
        tone(440, 0, 1.0, 0.025);
      }
    };
    play();
    const id = setInterval(play, kind === "incoming" ? 2500 : 3000);

    const originalTitle = document.title;
    let flip = false;
    const titleId =
      kind === "incoming"
        ? setInterval(() => {
            flip = !flip;
            document.title = flip ? "Incoming call · Blink" : originalTitle;
          }, 1000)
        : null;

    return () => {
      clearInterval(id);
      if (titleId) clearInterval(titleId);
      document.title = originalTitle;
      void ctx.close().catch(() => undefined);
    };
  }, [kind]);
}
