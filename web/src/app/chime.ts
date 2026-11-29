import { useEffect, useMemo, useState } from "react";

const KEY = "pb-chime";

/**
 * A short two-note chime when a new request arrives. iOS only allows audio after a tap,
 * so the context is unlocked on the first touch anywhere in the app.
 */
export function useChime() {
  const [enabled, setEnabled] = useState(() => localStorage.getItem(KEY) !== "off");
  const ctx = useMemo(() => ({ audio: null as AudioContext | null }), []);

  useEffect(() => {
    const unlock = () => {
      if (ctx.audio) return;
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      ctx.audio = new Ctor();
      const buffer = ctx.audio.createBuffer(1, 1, 22050);
      const src = ctx.audio.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.audio.destination);
      src.start(0);
    };
    window.addEventListener("pointerdown", unlock, { once: false, passive: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, [ctx]);

  return {
    enabled,
    toggle(next: boolean) {
      setEnabled(next);
      localStorage.setItem(KEY, next ? "on" : "off");
      if (next) this.play(true);
    },
    play(force = false) {
      if ((!enabled && !force) || !ctx.audio) return;
      const audio = ctx.audio;
      if (audio.state === "suspended") void audio.resume();
      const t = audio.currentTime;
      for (const [i, freq] of [880, 1320].entries()) {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t + i * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.18, t + i * 0.12 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.35);
        osc.connect(gain).connect(audio.destination);
        osc.start(t + i * 0.12);
        osc.stop(t + i * 0.12 + 0.4);
      }
    },
  };
}

export type Chime = ReturnType<typeof useChime>;
