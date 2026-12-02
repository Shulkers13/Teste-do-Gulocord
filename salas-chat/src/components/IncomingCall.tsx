import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Phone, PhoneOff, Video } from "lucide-react";
import { useStore } from "../store";
import { startLoop } from "../sounds";
import Avatar from "./Avatar";

/** Full-screen ring shown to the person being called from a DM. */
export default function IncomingCall() {
  const call = useStore((s) => s.incomingCall);
  const accept = useStore((s) => s.acceptCall);
  const decline = useStore((s) => s.declineCall);

  useEffect(() => {
    if (!call) return;
    const stop = startLoop("ring");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") decline();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      stop();
      document.removeEventListener("keydown", onKey);
    };
  }, [call, decline]);

  if (!call) return null;

  const caller = { id: call.from, name: call.name, color: call.color, avatar: call.avatar, status: "online" as const };

  return createPortal(
    <div
      className="fade-in fixed inset-0 z-[95] flex items-center justify-center bg-black/70 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-label={`Chamada de ${call.name}`}
    >
      <div className="pop-in w-full max-w-[320px] rounded-2xl bg-side px-6 pb-6 pt-8 text-center shadow-2xl">
        <div className="relative mx-auto h-24 w-24">
          <span className="absolute inset-0 animate-ping rounded-full bg-online/30" />
          <span className="absolute -inset-1 rounded-full ring-2 ring-online/60" />
          <div className="relative">
            <Avatar member={caller} size={96} />
          </div>
        </div>

        <h2 className="mt-5 truncate font-display text-[20px] font-extrabold text-dtext">{call.name}</h2>
        <p className="mt-1 flex items-center justify-center gap-1.5 text-[13px] text-muted">
          {call.video ? <Video size={14} /> : <Phone size={14} />}
          {call.video ? "Chamada de vídeo recebida…" : "Chamada de voz recebida…"}
        </p>

        <div className="mt-7 flex items-center justify-center gap-10">
          <div className="flex flex-col items-center gap-2">
            <button
              onClick={decline}
              aria-label="Recusar chamada"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-dnd text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
            >
              <PhoneOff size={22} />
            </button>
            <span className="text-[12px] font-semibold text-muted">Recusar</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <button
              onClick={accept}
              autoFocus
              aria-label="Aceitar chamada"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-online text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
            >
              {call.video ? <Video size={22} /> : <Phone size={22} />}
            </button>
            <span className="text-[12px] font-semibold text-muted">Aceitar</span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
