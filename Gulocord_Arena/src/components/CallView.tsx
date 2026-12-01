import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  ChevronDown,
  Hand,
  HeadphoneOff,
  Headphones,
  Mic,
  MicOff,
  MessageSquare,
  PhoneOff,
  ScreenShare,
  ScreenShareOff,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import { useStore } from "../store";
import { useSettings } from "../settings";
import { useRtc } from "../rtc";
import { useFlagsFor, useMemberMenu, useRoster } from "../hooks";
import type { Member, VoiceFlags } from "../types";
import Avatar from "./Avatar";

function VideoFeed({ stream, mirror = false }: { stream: MediaStream; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className={`absolute inset-0 h-full w-full object-contain ${mirror ? "-scale-x-100" : ""}`}
    />
  );
}

function Tile({
  name,
  flags,
  hand = false,
  onMenu,
  children,
}: {
  name: string;
  flags?: VoiceFlags;
  hand?: boolean;
  onMenu?: (e: MouseEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  const label = (
    <>
      {flags?.muted && <MicOff size={13} className="text-dnd" />}
      {flags?.deafened && <HeadphoneOff size={13} className="text-dnd" />}
      {name}
    </>
  );
  const labelCls =
    "absolute bottom-3 left-3 z-10 flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[13px] font-semibold text-white";
  return (
    <div
      onContextMenu={onMenu}
      className="relative min-h-[180px] overflow-hidden rounded-xl bg-gradient-to-b from-call to-call-2"
    >
      {children}
      {onMenu ? (
        <button
          type="button"
          onClick={onMenu}
          title="Botão direito: volume e opções"
          className={`${labelCls} transition-colors hover:bg-black/80`}
        >
          {label}
        </button>
      ) : (
        <div className={labelCls}>{label}</div>
      )}
      {hand && (
        <div className="absolute right-3 top-3 z-10 rounded-md bg-black/60 p-1.5 text-[#f0b232]">
          <Hand size={16} />
        </div>
      )}
    </div>
  );
}

const TONE = {
  default: "text-dtext",
  alert: "text-dnd",
  live: "text-online",
  warn: "text-[#f0b232]",
};

function Ctrl({
  label,
  onClick,
  tone = "default",
  children,
}: {
  label: string;
  onClick: () => void;
  tone?: keyof typeof TONE;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-12 w-14 items-center justify-center rounded-md bg-side transition-colors hover:bg-active ${TONE[tone]}`}
    >
      {children}
    </button>
  );
}

export default function CallView() {
  const { byId } = useRoster();
  const remotes = useRtc((s) => s.remotes);
  const connectedVoiceId = useStore((s) => s.connectedVoiceId);
  const voiceChannels = useStore((s) => s.voiceChannels);
  const voiceUsers = useStore((s) => s.voiceUsers);
  const flagsFor = useFlagsFor();
  const openMenu = useMemberMenu();
  // Effective state: includes mutes applied by an admin.
  const { muted: micMuted, deafened } = flagsFor("me");
  const camOn = useStore((s) => s.camOn);
  const camStream = useStore((s) => s.camStream);
  const screenOn = useStore((s) => s.screenOn);
  const screenStream = useStore((s) => s.screenStream);
  const setView = useStore((s) => s.setView);
  const toggleMic = useStore((s) => s.toggleMic);
  const toggleDeafen = useStore((s) => s.toggleDeafen);
  const toggleCam = useStore((s) => s.toggleCam);
  const toggleScreen = useStore((s) => s.toggleScreen);
  const leaveVoice = useStore((s) => s.leaveVoice);
  const [hand, setHand] = useState(false);
  const micLevel = useStore((s) => s.micLevel);
  const animatedSpeak = useSettings((s) => s.animatedSpeak);

  const ch = voiceChannels.find((c) => c.id === connectedVoiceId);
  if (!ch) return null;

  const people = (voiceUsers[ch.id] ?? [])
    .map((id) => byId.get(id))
    .filter((m): m is Member => !!m);
  const showScreen = screenOn && !!screenStream;
  const remoteScreens = Object.entries(remotes).filter(
    ([uid, r]) => !!r.screenStream && people.some((p) => p.id === uid)
  );
  const total = people.length + remoteScreens.length + (showScreen ? 1 : 0);
  const cols = total <= 1 ? "grid-cols-1" : total <= 4 ? "grid-cols-2" : "grid-cols-3";
  const avatarSize = total <= 1 ? 112 : 80;

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-chat">
      {/* Barra superior */}
      <div className="flex h-14 shrink-0 items-center gap-3 px-4">
        <button
          onClick={() => setView("chat")}
          aria-label="Voltar ao chat"
          className="flex h-9 w-10 shrink-0 items-center justify-center rounded-md bg-side text-muted transition-colors hover:text-dtext"
        >
          <ChevronDown size={18} />
        </button>
        <div className="flex h-9 flex-1 items-center justify-center gap-2 rounded-md bg-side text-[15px] font-bold text-dtext">
          <Volume2 size={17} className="text-faint" />
          {ch.name} · {people.length}
        </div>
        <button
          onClick={() => setView("chat")}
          aria-label="Abrir chat de texto"
          className="flex h-9 w-10 shrink-0 items-center justify-center rounded-md bg-side text-dtext transition-colors hover:bg-active"
        >
          <MessageSquare size={18} />
        </button>
      </div>

      {/* Palco */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-2">
        <div className={`grid h-full min-h-[280px] auto-rows-fr gap-3 ${cols}`}>
          {showScreen && screenStream && (
            <Tile name="Sua tela">
              <VideoFeed stream={screenStream} />
            </Tile>
          )}
          {people.map((m) => {
            const isMe = m.id === "me";
            const f = flagsFor(m.id);
            const remote = remotes[m.id];
            const showRemoteCam = !isMe && remote?.cam && remote.stream.getVideoTracks().length > 0;
            return (
              <Tile
                key={m.id}
                name={isMe ? `${m.name} (você)` : m.name}
                flags={f}
                hand={isMe && hand}
                onMenu={openMenu(m.id)}
              >
                {isMe && camOn && camStream ? (
                  <VideoFeed stream={camStream} mirror />
                ) : showRemoteCam && remote ? (
                  <VideoFeed stream={remote.stream} />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <Avatar
                      member={m}
                      size={avatarSize}
                      speaking={isMe && animatedSpeak && !f.muted && !f.deafened && micLevel > 0.04}
                    />
                  </div>
                )}
              </Tile>
            );
          })}
          {remoteScreens.map(([uid, remote]) => (
            <Tile key={`screen-${uid}`} name={`Tela de ${byId.get(uid)?.name ?? "alguém"}`}>
              {remote.screenStream && <VideoFeed stream={remote.screenStream} />}
            </Tile>
          ))}
        </div>
      </div>

      {/* Controles */}
      <div className="flex shrink-0 justify-center pb-5 pt-2">
        <div className="flex items-center gap-2.5 rounded-xl bg-rail px-4 py-3 shadow-lg">
          <Ctrl label={micMuted ? "Ativar microfone" : "Mutar microfone"} onClick={toggleMic} tone={micMuted ? "alert" : "default"}>
            {micMuted ? <MicOff size={20} /> : <Mic size={20} />}
          </Ctrl>
          <Ctrl label={deafened ? "Ativar áudio" : "Ensurdecer"} onClick={toggleDeafen} tone={deafened ? "alert" : "default"}>
            {deafened ? <HeadphoneOff size={20} /> : <Headphones size={20} />}
          </Ctrl>
          <Ctrl label={screenOn ? "Parar de compartilhar" : "Compartilhar tela"} onClick={() => toggleScreen()} tone={screenOn ? "live" : "default"}>
            {screenOn ? <ScreenShare size={20} /> : <ScreenShareOff size={20} />}
          </Ctrl>
          <Ctrl label={camOn ? "Desligar câmera" : "Ligar câmera"} onClick={() => toggleCam()} tone={camOn ? "live" : "default"}>
            {camOn ? <Video size={20} /> : <VideoOff size={20} />}
          </Ctrl>
          <Ctrl label={hand ? "Abaixar a mão" : "Levantar a mão"} onClick={() => setHand((v) => !v)} tone={hand ? "warn" : "default"}>
            <Hand size={20} />
          </Ctrl>
          <button
            onClick={leaveVoice}
            aria-label="Sair da call"
            title="Sair da call"
            className="flex h-12 w-16 items-center justify-center rounded-md bg-dnd text-white transition-colors hover:bg-[#d93639]"
          >
            <PhoneOff size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}
