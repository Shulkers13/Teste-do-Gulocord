import { useSettings } from "./settings";

type SoundKind = "join" | "leave" | "message" | "ring" | "dial";

const TONES = {
  join: { notes: [523, 784], gap: 0.11, duration: 0.13, gain: 0.13 },
  leave: { notes: [784, 523], gap: 0.11, duration: 0.13, gain: 0.13 },
  message: { notes: [740, 988], gap: 0.085, duration: 0.13, gain: 0.13 },
  ring: { notes: [784, 988, 1175, 988], gap: 0.15, duration: 0.18, gain: 0.18 },
  dial: { notes: [440, 480], gap: 0.26, duration: 0.24, gain: 0.17 },
};

type SoundContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };
let context: SoundContext | undefined;
let effects: GainNode | undefined;
let resuming: Promise<void> | undefined;
let sinkId = "";

function updateSoundOutput() {
  if (!context || !effects) return;
  const { sounds, outputId } = useSettings.getState();
  effects.gain.value = sounds ? 1 : 0;
  if (sinkId !== outputId && context.setSinkId) {
    sinkId = outputId;
    void context.setSinkId(outputId).catch(() => {});
  }
}

export function unlockSoundEffects() {
  if (!useSettings.getState().sounds) return;
  try {
    if (!context) {
      const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Audio) return;
      context = new Audio();
      effects = context.createGain();
      effects.connect(context.destination);
      updateSoundOutput();
    }
    if (context.state !== "running" && !resuming) {
      resuming = context.resume().catch(() => {}).finally(() => { resuming = undefined; });
    }
  } catch {
    // Audio effects are optional on browsers without Web Audio support.
  }
}

export function bindSoundEffects() {
  // Unlock during a user gesture, before asynchronous messages and call events arrive.
  const onGesture = (event: Event) => { if (event.isTrusted) unlockSoundEffects(); };
  document.addEventListener("click", onGesture, true);
  document.addEventListener("keydown", onGesture, true);
  const unsubscribe = useSettings.subscribe((next, previous) => {
    if (next.sounds !== previous.sounds || next.outputId !== previous.outputId) updateSoundOutput();
  });
  return () => {
    unsubscribe();
    document.removeEventListener("click", onGesture, true);
    document.removeEventListener("keydown", onGesture, true);
  };
}

/** Plays a controllable effect without queuing old notifications on a locked tab. */
export function playSound(kind: SoundKind) {
  if (!useSettings.getState().sounds) return;
  if (navigator.userActivation?.isActive) unlockSoundEffects();
  const audio = context;
  const output = effects;
  if (!audio || !output) return;

  let cancelled = false;
  let group: GainNode | undefined;
  const startedAt = performance.now();
  const schedule = () => {
    if (cancelled || !useSettings.getState().sounds || audio.state !== "running") return;
    const { notes, gap, duration, gain } = TONES[kind];
    const effect = audio.createGain();
    group = effect;
    effect.connect(output);
    let playing = notes.length;
    const startAt = audio.currentTime + 0.015;
    notes.forEach((frequency, i) => {
      const start = startAt + i * gap;
      const oscillator = audio.createOscillator();
      const envelope = audio.createGain();
      oscillator.frequency.value = frequency;
      envelope.gain.setValueAtTime(0.0001, start);
      envelope.gain.exponentialRampToValueAtTime(gain, start + 0.015);
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      oscillator.connect(envelope).connect(effect);
      oscillator.addEventListener("ended", () => {
        oscillator.disconnect();
        envelope.disconnect();
        if (--playing === 0) effect.disconnect();
      }, { once: true });
      oscillator.start(start);
      oscillator.stop(start + duration + 0.01);
    });
  };

  if (audio.state === "running") schedule();
  else void resuming?.then(() => { if (performance.now() - startedAt < 500) schedule(); });

  return () => {
    cancelled = true;
    group?.disconnect();
  };
}

export function startLoop(kind: "ring" | "dial") {
  let stop = playSound(kind);
  const id = window.setInterval(() => {
    stop?.();
    stop = playSound(kind);
  }, kind === "ring" ? 2200 : 2100);
  return () => {
    window.clearInterval(id);
    stop?.();
  };
}
