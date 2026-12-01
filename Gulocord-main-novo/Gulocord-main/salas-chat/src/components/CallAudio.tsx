import { useEffect, useRef } from "react";
import { useRtc } from "../rtc";
import { useStore } from "../store";

function RemoteAudio({ stream, muted }: { stream: MediaStream; muted: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return <audio ref={ref} autoPlay playsInline muted={muted} />;
}

/** Keeps remote call audio playing even when the user navigates back to the chat. */
export default function CallAudio() {
  const remotes = useRtc((s) => s.remotes);
  const connected = useStore((s) => s.connectedVoiceId);
  const deafened = useStore((s) => !!(s.flags.me?.serverDeafened || s.deafened));
  if (!connected) return null;
  return (
    <div className="hidden" aria-hidden>
      {Object.entries(remotes).map(([uid, remote]) => (
        <RemoteAudio key={uid} stream={remote.stream} muted={deafened} />
      ))}
    </div>
  );
}
