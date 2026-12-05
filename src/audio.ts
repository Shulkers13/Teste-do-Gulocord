/**
 * Motor de áudio do microfone:
 *   micro -> analisador (medidor de nível)
 *         -> compressor (supressor "Forte")
 *         -> portão de ruído (gate)
 *         -> destino (stream usado pela call)
 *   e, se "Ouvir seu microfone" estiver ligado, também -> saída de áudio.
 */

export interface MicOptions {
  deviceId: string;
  noise: "off" | "padrao" | "forte";
  aggr: number; // 0-100 (força do compressor)
  sens: number; // 0-10 (sensibilidade do portão)
  listen: boolean;
  outputId: string;
}

type SinkCapable = AudioContext & { setSinkId?: (id: string) => Promise<void> };

let seq = 0;
let rawStream: MediaStream | null = null;
let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let comp: DynamicsCompressorNode | null = null;
let gate: GainNode | null = null;
let listenGain: GainNode | null = null;
let dest: MediaStreamAudioDestinationNode | null = null;
let raf = 0;
let live: MicOptions | null = null;

async function getRaw(opts: MicOptions): Promise<MediaStream> {
  const base: MediaTrackConstraints = {
    echoCancellation: true,
    autoGainControl: true,
    noiseSuppression: opts.noise !== "off",
  };
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: opts.deviceId ? { ...base, deviceId: { exact: opts.deviceId } } : base,
    });
  } catch (err) {
    if ((err as DOMException).name === "NotAllowedError") throw err;
    // Dispositivo escolhido indisponível: usa o padrão do sistema.
    return navigator.mediaDevices.getUserMedia({ audio: base });
  }
}

function applyChain(o: MicOptions) {
  if (!ctx || !comp || !listenGain) return;
  live = o;
  if (o.noise === "forte") {
    comp.threshold.value = -38;
    comp.knee.value = 6;
    comp.ratio.value = 3 + (o.aggr / 100) * 17;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
  } else {
    // Padrão/Desligado: sem compressão (o filtro nativo do navegador já atua)
    comp.threshold.value = 0;
    comp.ratio.value = 1;
  }
  listenGain.gain.value = o.listen ? 1 : 0;
  (ctx as SinkCapable).setSinkId?.(o.outputId)?.catch(() => {});
}

/** Inicia (ou reinicia) o microfone. Devolve o stream processado ou null se foi substituído. */
export async function startMic(
  opts: MicOptions,
  onLevel: (v: number) => void
): Promise<MediaStream | null> {
  stopMic();
  const my = seq;

  // Create/resume the processing context while the call button still has user activation.
  const AudioContextCtor =
    window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) throw new Error("Este navegador não oferece suporte ao áudio da chamada.");
  const audioContext = new AudioContextCtor();
  ctx = audioContext;
  try {
    if (audioContext.state !== "running") await audioContext.resume();
  } catch {
    // Some browsers delay resume until another user gesture.
  }

  let raw: MediaStream;
  try {
    raw = await getRaw(opts);
  } catch (err) {
    if (my === seq) {
      ctx = null;
      void audioContext.close().catch(() => {});
    }
    throw err;
  }
  if (my !== seq) {
    raw.getTracks().forEach((t) => t.stop());
    void audioContext.close().catch(() => {});
    return null;
  }

  rawStream = raw;
  ctx = audioContext;
  const src = audioContext.createMediaStreamSource(raw);
  analyser = audioContext.createAnalyser();
  analyser.fftSize = 1024;
  comp = audioContext.createDynamicsCompressor();
  gate = audioContext.createGain();
  listenGain = audioContext.createGain();
  dest = audioContext.createMediaStreamDestination();

  src.connect(analyser);
  src.connect(comp);
  comp.connect(gate);
  gate.connect(dest);
  gate.connect(listenGain);
  listenGain.connect(audioContext.destination);
  applyChain(opts);
  if (audioContext.state !== "running") void audioContext.resume().catch(() => {});

  const buf = new Float32Array(analyser.fftSize);
  const tick = () => {
    if (my !== seq || !analyser || !gate || !ctx || !live) return;
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);

    onLevel(Math.min(1, rms * 5));

    if (live.noise === "forte") {
      const threshold = 0.02 + (1 - live.sens / 10) * 0.05;
      const open = rms > threshold;
      gate.gain.setTargetAtTime(open ? 1 : 0, ctx.currentTime, open ? 0.01 : 0.15);
    } else {
      gate.gain.setTargetAtTime(1, ctx.currentTime, 0.01);
    }
  };
  // setInterval keeps firing even when the tab or headless window is throttled.
  raf = window.setInterval(tick, 90);
  return dest.stream;
}

/** Aplica mudanças de compressão, "ouvir microfone" e saída sem reiniciar o stream. */
export function updateLive(opts: MicOptions) {
  if (ctx) applyChain(opts);
}

export function stopMic() {
  seq++;
  window.clearInterval(raf);
  rawStream?.getTracks().forEach((t) => t.stop());
  void ctx?.close().catch(() => {});
  rawStream = null;
  ctx = null;
  analyser = null;
  comp = null;
  gate = null;
  listenGain = null;
  dest = null;
  live = null;
}
