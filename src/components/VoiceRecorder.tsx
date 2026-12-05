import { useEffect, useRef, useState } from "react";
import { Pause, Play, Send, Square, Trash2 } from "lucide-react";
import { formatDuration } from "../utils/files";

const MAX_SECONDS = 300;

function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  return (
    candidates.find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    }) ?? ""
  );
}

export default function VoiceRecorder({
  onSend,
  onCancel,
  onError,
  maxSeconds = MAX_SECONDS,
}: {
  onSend: (blob: Blob, durationSec: number, mimeType: string) => void;
  onCancel: () => void;
  onError: (message: string) => void;
  maxSeconds?: number;
}) {
  const [phase, setPhase] = useState<"recording" | "preview">("recording");
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDur, setPreviewDur] = useState(0);
  const [playing, setPlaying] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef(0);
  const levelTimerRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement>(null);
  const blobRef = useRef<Blob | null>(null);
  const mimeRef = useRef("audio/webm");
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const cleanup = () => {
    window.clearInterval(timerRef.current);
    window.clearInterval(levelTimerRef.current);
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    analyserRef.current = null;
  };

  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
          throw new Error("unsupported");
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const mimeType = pickMimeType();
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        mimeRef.current = recorder.mimeType || mimeType || "audio/webm";
        chunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunksRef.current.push(e.data);
        };
        recorder.start(250);
        recorderRef.current = recorder;

        try {
          const Ctx = window.AudioContext;
          const ctx = new Ctx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          analyserRef.current = analyser;
          void ctx.resume().catch(() => {});
          const buf = new Uint8Array(analyser.fftSize);
          levelTimerRef.current = window.setInterval(() => {
            analyser.getByteTimeDomainData(buf);
            let peak = 0;
            for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i] - 128) / 128);
            setLevel((prev) => prev * 0.6 + Math.min(1, peak * 1.6) * 0.4);
          }, 90);
        } catch {
          // Level meter is decorative; recording works without it.
        }

        const startedAt = Date.now();
        timerRef.current = window.setInterval(() => {
          const s = (Date.now() - startedAt) / 1000;
          setElapsed(s);
          if (s >= maxSeconds) stopToPreview();
        }, 250);
      } catch {
        onError("Não foi possível acessar o microfone. Verifique a permissão.");
        onCancel();
      }
    };
    void start();
    return () => {
      cancelled = true;
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopToPreview = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive" || phaseRef.current !== "recording") return;
    recorder.onstop = () => {
      window.clearInterval(timerRef.current);
      window.clearInterval(levelTimerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      void audioCtxRef.current?.close().catch(() => {});
      const blob = new Blob(chunksRef.current, { type: mimeRef.current });
      if (!blob.size) {
        onError("A gravação ficou vazia. Tente de novo.");
        onCancel();
        return;
      }
      blobRef.current = blob;
      setPreviewDur(elapsed);
      setPreviewUrl(URL.createObjectURL(blob));
      setPhase("preview");
    };
    recorder.stop();
  };

  const cancelAll = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    blobRef.current = null;
    cleanup();
    onCancel();
  };

  const togglePreview = async () => {
    const el = previewAudioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      return;
    }
    try {
      await el.play();
    } catch {
      // ignore
    }
  };

  const send = () => {
    if (blobRef.current) onSend(blobRef.current, previewDur, mimeRef.current);
  };

  const bars = Array.from({ length: 24 }, (_, i) => {
    const wave = 0.35 + 0.65 * Math.abs(Math.sin(i * 0.7));
    return Math.max(0.12, Math.min(1, level * 1.4 * wave + 0.08));
  });

  if (phase === "preview" && previewUrl) {
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={cancelAll}
          aria-label="Descartar áudio"
          title="Descartar"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-rail text-dnd transition-colors hover:bg-hover"
        >
          <Trash2 size={18} />
        </button>
        <button
          type="button"
          onClick={togglePreview}
          aria-label={playing ? "Pausar prévia" : "Ouvir prévia"}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-colors hover:bg-accent-hover"
        >
          {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-dtext">
            Prévia · {formatDuration(previewDur)}
          </p>
          <p className="truncate text-[12px] text-faint">Ouça antes de enviar</p>
        </div>
        <button
          type="button"
          onClick={send}
          aria-label="Enviar áudio"
          title="Enviar áudio"
          className="flex h-10 shrink-0 items-center gap-2 rounded-md bg-accent px-4 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover"
        >
          <Send size={16} />
          Enviar
        </button>
        <audio
          ref={previewAudioRef}
          src={previewUrl}
          className="hidden"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
        />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={cancelAll}
        aria-label="Cancelar gravação"
        title="Cancelar"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-rail text-dnd transition-colors hover:bg-hover"
      >
        <Trash2 size={18} />
      </button>
      <div className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg bg-input px-3">
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          <span className="absolute h-full w-full animate-ping rounded-full bg-dnd opacity-60" />
          <span className="h-2.5 w-2.5 rounded-full bg-dnd" />
        </span>
        <span className="shrink-0 text-[14px] font-semibold tabular-nums text-dtext">
          {formatDuration(elapsed)}
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-[2px]" aria-hidden>
          {bars.map((h, i) => (
            <span
              key={i}
              className="w-[3px] shrink-0 rounded-full bg-dnd transition-[height] duration-100"
              style={{ height: `${Math.round(h * 24)}px`, opacity: 0.45 + h * 0.55 }}
            />
          ))}
        </div>
        <span className="hidden shrink-0 text-[11px] text-faint sm:inline">
          máx {formatDuration(maxSeconds)}
        </span>
      </div>
      <button
        type="button"
        onClick={stopToPreview}
        aria-label="Parar e revisar áudio"
        title="Parar e revisar"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent text-white transition-colors hover:bg-accent-hover"
      >
        <Square size={16} />
      </button>
    </div>
  );
}
