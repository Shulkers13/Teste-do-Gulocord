import { useSettings } from "./settings";

type SoundKind = "join" | "leave" | "message" | "ring" | "dial";

const NOTES: Record<SoundKind, number[]> = {
  join: [523, 784],
  leave: [784, 523],
  message: [880],
  // Incoming call: bright three-note ring. Outgoing: soft double beep.
  ring: [784, 988, 1175, 988],
  dial: [440, 440],
};

/** Repeats a sound until the returned function is called (ringtone / dialing tone). */
export function startLoop(kind: "ring" | "dial", everyMs = kind === "ring" ? 1800 : 2600) {
  playSound(kind);
  const id = window.setInterval(() => playSound(kind), everyMs);
  return () => window.clearInterval(id);
}

let ctx: AudioContext | null = null;

/** Toca um pequeno efeito sonoro, se os sons estiverem ligados nas configurações. */
export function playSound(kind: SoundKind) {
  const { sounds, outputId } = useSettings.getState();
  if (!sounds) return;
  try {
    if (!ctx) ctx = new AudioContext();
    const c = ctx;
    void c.resume().catch(() => {});
    (c as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId?.(outputId)?.catch(() => {});

    const t0 = c.currentTime;
    const gap = kind === "dial" ? 0.35 : 0.12;
    NOTES[kind].forEach((freq, i) => {
      const start = t0 + i * gap;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.15, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      osc.connect(gain).connect(c.destination);
      osc.start(start);
      osc.stop(start + 0.13);
    });
  } catch {
    // Sem suporte a áudio: ignora silenciosamente.
  }
}
