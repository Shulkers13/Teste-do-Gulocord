import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from "react";
import { Download, Pause, Play } from "lucide-react";
import { formatDuration } from "../utils/files";

function barsForSeed(seed: string, count = 32): number[] {
  let hash = 7;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return Array.from({ length: count }, (_, i) => {
    const x = Math.sin(hash + i * 12.9898) * 43758.5453;
    return 0.22 + (x - Math.floor(x)) * 0.78;
  });
}

export default function AudioPlayer({
  src,
  name,
  durationSec,
  onDownload,
}: {
  src: string;
  name: string;
  durationSec?: number;
  onDownload: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(durationSec ?? 0);
  const id = useId();
  const bars = useMemo(() => barsForSeed(`${name}:${src.length}`), [name, src.length]);

  useEffect(() => {
    if (durationSec) setDuration(durationSec);
  }, [durationSec]);

  useEffect(() => {
    setPlaying(false);
    setCurrent(0);
  }, [src]);

  useEffect(() => {
    const pauseOthers = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) audioRef.current?.pause();
    };
    window.addEventListener("gulocord-audio-play", pauseOthers);
    return () => window.removeEventListener("gulocord-audio-play", pauseOthers);
  }, [id]);

  const toggle = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      return;
    }
    window.dispatchEvent(new CustomEvent("gulocord-audio-play", { detail: id }));
    try {
      await el.play();
    } catch {
      // Playback was interrupted (e.g. another player started first).
    }
  };

  const seek = (e: MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = frac * duration;
    setCurrent(el.currentTime);
  };

  const progress = duration > 0 ? current / duration : 0;

  return (
    <div className="mt-1.5 flex w-full max-w-[340px] items-center gap-2.5 rounded-lg border border-rail bg-side p-2.5">
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? `Pausar ${name}` : `Ouvir ${name}`}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-colors hover:bg-accent-hover"
      >
        {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div
          onClick={seek}
          role="slider"
          aria-label={`Reproduzir ${name}`}
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(current)}
          className="flex h-7 cursor-pointer items-center gap-[2px]"
        >
          {bars.map((h, i) => (
            <span
              key={i}
              className={`w-[3px] shrink-0 rounded-full ${i / bars.length < progress ? "bg-accent" : "bg-white/20"}`}
              style={{ height: `${Math.round(h * 100)}%` }}
            />
          ))}
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-faint">
          <span className="tabular-nums">
            {formatDuration(current)} / {formatDuration(duration)}
          </span>
          <span className="max-w-[140px] truncate">{name}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={onDownload}
        aria-label={`Baixar áudio ${name}`}
        title="Baixar áudio"
        className="flex shrink-0 items-center justify-center rounded-md p-2 text-muted transition-colors hover:bg-hover hover:text-dtext"
      >
        <Download size={18} />
      </button>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        className="hidden"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={() => setCurrent(audioRef.current?.currentTime ?? 0)}
        onLoadedMetadata={() => {
          const d = audioRef.current?.duration;
          if (d && Number.isFinite(d)) setDuration(d);
        }}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
      />
    </div>
  );
}
