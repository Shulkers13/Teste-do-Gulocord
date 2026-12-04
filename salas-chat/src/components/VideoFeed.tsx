import { useEffect, useRef } from "react";

export default function VideoFeed({ stream, mirror = false, label }: {
  stream: MediaStream;
  mirror?: boolean;
  label?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    return () => { video.srcObject = null; };
  }, [stream]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      aria-label={label}
      className={`absolute inset-0 h-full w-full object-contain ${mirror ? "-scale-x-100" : ""}`}
    />
  );
}