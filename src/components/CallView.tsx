import { useState, type MouseEvent, type ReactNode } from "react";
import {
  ChevronDown,
  Hand,
  HeadphoneOff,
  Headphones,
  Lock,
  Mic,
  MicOff,
  MessageSquare,
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import { useStore } from "../store";
import { useRtc } from "../rtc";
import { useFlagsFor, useMemberMenu, useRoster, useSpeaking } from "../hooks";
import type { Member, VoiceFlags } from "../types";
import Avatar from "./Avatar";
import ScreenShareControls from "./ScreenShareControls";
import SharedScreenTile from "./SharedScreenTile";
import VideoFeed from "./VideoFeed";

function Tile({
  name,
  flags,
  hand = false,
  speaking = false,
  onMenu,
  children,
}: {
  name: string;
  flags?: VoiceFlags;
  hand?: boolean;
  speaking?: boolean;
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
      className={`relative min-h-[180px] overflow-hidden rounded-xl bg-gradient-to-b from-call to-call-2 transition-shadow duration-150 ${
        speaking ? "ring-2 ring-online shadow-[0_0_16px_rgba(35,165,90,0.45)]" : ""
      }`}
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
      className={`flex h-10 w-10 items-center justify-center rounded-md bg-side transition-colors hover:bg-active sm:h-12 sm:w-14 ${TONE[tone]}`}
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
  const leaveVoice = useStore((s) => s.leaveVoice);
  const outgoingCall = useStore((s) => s.outgoingCall);
  const openDm = useStore((s) => s.openDm);
  const [hand, setHand] = useState(false);
  const isSpeaking = useSpeaking();

  const ch = voiceChannels.find((c) => c.id === connectedVoiceId);
  const peerInCall = !!ch && (voiceUsers[ch.id] ?? []).some((id) => id !== "me");
  // Private call waiting for the other person to pick up.
  const ringingOut = !!ch?.private && !peerInCall && outgoingCall?.channel === ch.id && !outgoingCall.accepted;

  if (!ch) return null;

  const privatePeer = ch.private && ch.peerId ? byId.get(ch.peerId) : undefined;
  const people = (voiceUsers[ch.id] ?? [])
    .map((id) => byId.get(id))
    .filter((m): m is Member => !!m);
  const remotePeople = people.filter((person) => person.id !== "me");
  const failedAudio = remotePeople.filter((person) => remotes[person.id]?.connectionState === "failed");
  const audioConnected = remotePeople.length > 0 && remotePeople.every(
    (person) => remotes[person.id]?.connectionState === "connected"
  );
  const showScreen = screenOn && !!screenStream;
  const remoteScreens = Object.entries(remotes).filter(
    ([uid, r]) => r.screen && !!r.screenStream && people.some((p) => p.id === uid)
  );
  const screenCount = remoteScreens.length + (showScreen ? 1 : 0);
  const total = people.length + screenCount;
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
          {ch.private ? (
            <Lock size={15} className="text-faint" aria-label="Chamada privada" />
          ) : (
            <Volume2 size={17} className="text-faint" />
          )}
          {ch.private ? `Chamada privada com ${privatePeer?.name ?? ch.name.replace(/^Chamada com /, "")}` : `${ch.name} · ${people.length}`}
        </div>
        <button
          onClick={() => (ch.private && ch.peerId ? openDm(ch.peerId) : setView("chat"))}
          aria-label={ch.private ? "Abrir mensagens privadas" : "Abrir chat de texto"}
          title={ch.private ? "Abrir mensagens privadas" : "Abrir chat de texto"}
          className="flex h-9 w-10 shrink-0 items-center justify-center rounded-md bg-side text-dtext transition-colors hover:bg-active"
        >
          <MessageSquare size={18} />
        </button>
      </div>

      {remotePeople.length > 0 && !ringingOut && (
        <div
          role="status"
          className={`mx-4 mb-2 rounded-md px-3 py-2 text-center text-[12px] font-medium ${
            failedAudio.length > 0
              ? "bg-dnd/15 text-[#ffb3b4]"
              : audioConnected
                ? "bg-online/10 text-online"
                : "bg-idle/10 text-[#f0b232]"
          }`}
        >
          {failedAudio.length > 0
            ? `A conexão de voz falhou com ${failedAudio.map((person) => person.name).join(", ")}. Verifique o TURN em Configurações > Servidor e chamadas.`
            : audioConnected
              ? "Áudio conectado"
              : "Conectando o áudio da chamada..."}
        </div>
      )}

      {ringingOut && (
        <div className="fade-in flex min-h-0 flex-1 flex-col items-center justify-center px-4 text-center">
          <div className="relative h-28 w-28">
            <span className="absolute inset-0 animate-ping rounded-full bg-online/25" />
            <span className="absolute -inset-1 rounded-full ring-2 ring-online/50" />
            <div className="relative">
              {privatePeer ? (
                <Avatar member={privatePeer} size={112} />
              ) : (
                <div className="flex h-28 w-28 items-center justify-center rounded-full bg-active text-muted">
                  <Phone size={36} />
                </div>
              )}
            </div>
          </div>
          <h2 className="mt-6 font-display text-[22px] font-extrabold text-dtext">
            {privatePeer?.name ?? "Chamando"}
          </h2>
          <p className="mt-1 text-[14px] text-muted">
            {outgoingCall?.video ? "Chamada de vídeo" : "Chamando"}
            <span className="inline-flex w-5 justify-start">
              <span className="typing-dot">.</span>
              <span className="typing-dot">.</span>
              <span className="typing-dot">.</span>
            </span>
          </p>
          <button
            onClick={leaveVoice}
            className="mt-8 flex items-center gap-2 rounded-full bg-dnd px-6 py-2.5 text-[14px] font-semibold text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
          >
            <PhoneOff size={18} />
            Cancelar chamada
          </button>
        </div>
      )}

      {/* Palco */}
      <div className={`min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-2 ${ringingOut ? "hidden" : ""}`}>
        <div className={`grid h-full min-h-[280px] auto-rows-fr gap-3 ${cols}`}>
          {showScreen && screenStream && (
            <SharedScreenTile key={`${ch.id}:screen:me`} ownerId="me" title="Sua tela" stream={screenStream} wide={screenCount === 1} />
          )}
          {remoteScreens.map(([uid, remote]) => remote.screenStream && (
            <SharedScreenTile
              key={`${ch.id}:screen:${uid}`}
              ownerId={uid}
              title={`Tela de ${byId.get(uid)?.name ?? "alguém"}`}
              stream={remote.screenStream}
              wide={screenCount === 1}
            />
          ))}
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
                speaking={isSpeaking(m.id)}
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
                      speaking={isSpeaking(m.id)}
                    />
                  </div>
                )}
              </Tile>
            );
          })}
        </div>
      </div>

      {/* Controles */}
      <div className="flex shrink-0 justify-center px-2 pb-5 pt-2">
        <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl bg-rail px-2 py-3 shadow-lg sm:gap-2.5 sm:px-4">
          <Ctrl label={micMuted ? "Ativar microfone" : "Mutar microfone"} onClick={toggleMic} tone={micMuted ? "alert" : "default"}>
            {micMuted ? <MicOff size={20} /> : <Mic size={20} />}
          </Ctrl>
          <Ctrl label={deafened ? "Ativar áudio" : "Ensurdecer"} onClick={toggleDeafen} tone={deafened ? "alert" : "default"}>
            {deafened ? <HeadphoneOff size={20} /> : <Headphones size={20} />}
          </Ctrl>
          <ScreenShareControls compact />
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
            className="flex h-10 w-12 items-center justify-center rounded-md bg-dnd text-white transition-colors hover:bg-[#d93639] sm:h-12 sm:w-16"
          >
            <PhoneOff size={20} />
          </button>
        </div>
      </div>
    </div>
  );
}
