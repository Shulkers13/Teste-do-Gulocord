import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import { useRtc } from "../rtc";
import { useSettings } from "../settings";
import { startLoop } from "../sounds";
import { useStore } from "../store";

type PlaybackRetry = { uid: string; retry: () => void } | null;
type AudioElementWithSink = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

function RemoteAudio({
  uid,
  stream,
  muted,
  volume,
  outputId,
  onPlaybackBlocked,
}: {
  uid: string;
  stream: MediaStream;
  muted: boolean;
  volume: number;
  outputId: string;
  onPlaybackBlocked: (uid: string, retry: (() => void) | null) => void;
}) {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;

    let active = true;
    const tracks = stream.getAudioTracks();
    audio.srcObject = stream;
    audio.muted = muted;
    audio.volume = Math.max(0, Math.min(1, volume / 100));

    const retry = () => {
      const player = ref.current;
      if (!active || !player || muted) return;
      player.muted = false;
      void player.play().then(
        () => active && onPlaybackBlocked(uid, null),
        () => active && onPlaybackBlocked(uid, retry)
      );
    };

    const play = () => {
      if (!active || muted || tracks.length === 0) return;
      void audio.play().then(
        () => active && onPlaybackBlocked(uid, null),
        () => active && onPlaybackBlocked(uid, retry)
      );
    };

    if (muted) {
      audio.pause();
      onPlaybackBlocked(uid, null);
    } else {
      play();
      for (const track of tracks) track.addEventListener("unmute", play);
    }

    const output = audio as AudioElementWithSink;
    if (outputId && output.setSinkId) void output.setSinkId(outputId).catch(() => {});

    return () => {
      active = false;
      for (const track of tracks) track.removeEventListener("unmute", play);
      onPlaybackBlocked(uid, null);
      if (audio.srcObject === stream) audio.srcObject = null;
    };
  }, [uid, stream, muted, volume, outputId, onPlaybackBlocked]);

  return <audio ref={ref} autoPlay playsInline muted={muted} className="sr-only" />;
}

/** Keeps remote call audio playing even when the user navigates back to the chat. */
export default function CallAudio() {
  const remotes = useRtc((s) => s.remotes);
  const connected = useStore((s) => s.connectedVoiceId);
  const deafened = useStore((s) => !!(s.flags.me?.serverDeafened || s.deafened));
  const sounds = useSettings((s) => s.sounds);
  const volumes = useSettings((s) => s.volumes);
  const outputId = useSettings((s) => s.outputId);
  const [blockedAudio, setBlockedAudio] = useState<PlaybackRetry>(null);
  const onPlaybackBlocked = useCallback((uid: string, retry: (() => void) | null) => {
    setBlockedAudio((current) => {
      if (retry) return { uid, retry };
      return current?.uid === uid ? null : current;
    });
  }, []);
  const tone = useStore((s) => {
    if (!s.serverOnline) return null;
    if (s.incomingCall) return "ring" as const;
    const out = s.outgoingCall;
    return out && !out.accepted && s.connectedVoiceId === out.channel &&
      !s.voiceUsers[out.channel]?.includes(out.peerId) ? "dial" as const : null;
  });
  useEffect(() => sounds && tone ? startLoop(tone) : undefined, [tone, sounds]);

  if (!connected) return null;
  return (
    <>
      <div className="sr-only" aria-hidden>
        {Object.entries(remotes).map(([uid, remote]) => (
          <RemoteAudio
            key={uid}
            uid={uid}
            stream={remote.stream}
            muted={deafened}
            volume={volumes[uid] ?? 100}
            outputId={outputId}
            onPlaybackBlocked={onPlaybackBlocked}
          />
        ))}
      </div>
      {blockedAudio && !deafened && (
        <button
          type="button"
          onClick={blockedAudio.retry}
          className="fade-in fixed bottom-6 left-1/2 z-[80] flex -translate-x-1/2 items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-[14px] font-bold text-white shadow-xl transition-colors hover:bg-accent-hover"
        >
          <Volume2 size={17} />
          Ativar áudio da chamada
        </button>
      )}
    </>
  );
}
