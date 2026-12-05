import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  HeadphoneOff,
  MessageSquare,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  UserX,
  type LucideIcon,
} from "lucide-react";
import { useStore, type ContextMenuState } from "../store";
import { useAdmin } from "../admin";
import { useSettings } from "../settings";
import { useFlagsFor, useRoster } from "../hooks";
import Avatar from "./Avatar";

function MenuItem({
  icon: Icon,
  danger = false,
  onClick,
  children,
}: {
  icon: LucideIcon;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] font-medium transition-colors ${
        danger ? "text-dnd hover:bg-dnd hover:text-white" : "text-dtext hover:bg-hover"
      }`}
    >
      <Icon size={15} className="shrink-0" />
      {children}
    </button>
  );
}

/** Person menu opened by right-click (or click) on someone in the sidebar, call or chat. */
export default function UserMenu() {
  const menu = useStore((s) => s.contextMenu);
  if (!menu) return null;
  // Portaled to <body> so the text-size zoom on #root does not offset the pointer position.
  return createPortal(<MenuBody key={`${menu.id}-${menu.x}-${menu.y}`} {...menu} />, document.body);
}

function MenuBody({ id, x, y }: ContextMenuState) {
  const close = useStore((s) => s.closeContextMenu);
  const voiceUsers = useStore((s) => s.voiceUsers);
  const voiceChannels = useStore((s) => s.voiceChannels);
  const connectedVoiceId = useStore((s) => s.connectedVoiceId);
  const restartMic = useStore((s) => s.restartMic);
  const showToast = useStore((s) => s.showToast);
  const setServerMute = useStore((s) => s.setServerMute);
  const setServerDeafen = useStore((s) => s.setServerDeafen);
  const moveToVoice = useStore((s) => s.moveToVoice);
  const disconnectFromVoice = useStore((s) => s.disconnectFromVoice);
  const kickMember = useStore((s) => s.kickMember);
  const openDm = useStore((s) => s.openDm);
  const startPrivateCall = useStore((s) => s.startPrivateCall);
  const serverOnline = useStore((s) => s.serverOnline);
  const isAdmin = useAdmin((s) => s.authenticated);
  const volume = useSettings((s) => s.volumes[id] ?? 100);
  const volumes = useSettings((s) => s.volumes);
  const update = useSettings((s) => s.update);
  const { byId } = useRoster();
  const flagsFor = useFlagsFor();

  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [confirmKick, setConfirmKick] = useState(false);

  const member = byId.get(id);

  // Keep the menu inside the window, also when its height changes (kick confirmation).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const m = 8;
    setPos({
      left: Math.max(m, Math.min(x, window.innerWidth - r.width - m)),
      top: Math.max(m, Math.min(y, window.innerHeight - r.height - m)),
    });
  }, [x, y, confirmKick]);

  useEffect(() => {
    ref.current?.focus();
    const inside = (t: EventTarget | null) => !!ref.current?.contains(t as Node);
    const onDown = (e: MouseEvent) => !inside(e.target) && close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const onScroll = (e: Event) => !inside(e.target) && close();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [close]);

  useEffect(() => {
    if (!member) close();
  }, [member, close]);

  if (!member) return null;

  const isMe = id === "me";
  const name = member.name;
  const flags = flagsFor(id);
  const currentChannel =
    Object.entries(voiceUsers).find(([, ids]) => ids.includes(id))?.[0] ?? null;
  const inCall = !!currentChannel;
  const moveTargets = voiceChannels.filter((c) => c.id !== currentChannel && !c.private);

  const reconnect = async () => {
    close();
    if (!isMe) {
      showToast(`Áudio de ${name} reconectado`);
      return;
    }
    if (!connectedVoiceId) {
      showToast("Entre em uma call para reconectar o microfone.");
      return;
    }
    await restartMic();
    showToast(
      useStore.getState().micStream
        ? "Microfone reconectado"
        : "Não foi possível acessar o microfone."
    );
  };

  const toggleServerMute = () => {
    setServerMute(id, !flags.serverMuted);
    showToast(flags.serverMuted ? `${name} pode falar de novo` : `${name} foi silenciado no servidor`);
    close();
  };

  const toggleServerDeafen = () => {
    setServerDeafen(id, !flags.serverDeafened);
    showToast(flags.serverDeafened ? `${name} voltou a ouvir` : `${name} foi ensurdecido no servidor`);
    close();
  };

  const move = (channelId: string) => {
    const channel = voiceChannels.find((c) => c.id === channelId);
    if (!channel) return;
    moveToVoice(id, channelId);
    showToast(`${name} movido para ${channel.name}`);
    close();
  };

  const disconnect = () => {
    disconnectFromVoice(id);
    showToast(`${name} foi desconectado da call`);
    close();
  };

  const kick = () => {
    kickMember(id);
    showToast(`${name} foi expulso da sala`);
  };

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Opções de ${name}`}
      tabIndex={-1}
      onContextMenu={(e) => e.preventDefault()}
      className="pop-in fixed z-[90] w-[248px] rounded-lg border border-black/20 bg-side p-3 text-dtext shadow-[0_8px_24px_rgba(0,0,0,0.45)] outline-none"
      style={{ left: pos.left, top: pos.top }}
    >
      <div className="flex items-center gap-2">
        <Avatar member={member} size={28} />
        <p className="min-w-0 truncate font-display text-[16px] font-bold">
          {name}
          {isMe && <span className="font-sans text-[12px] font-medium text-faint"> (você)</span>}
        </p>
      </div>

      {!isMe && (
        <div className="mt-3">
          <label htmlFor="menu-volume" className="text-[12px] text-muted">
            Volume: {volume}%
          </label>
          <input
            id="menu-volume"
            type="range"
            min={0}
            max={200}
            step={5}
            value={volume}
            onChange={(e) => update({ volumes: { ...volumes, [id]: Number(e.target.value) } })}
            className="mt-1.5 w-full accent-accent"
          />
        </div>
      )}

      <button
        type="button"
        onClick={reconnect}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-md bg-input px-3 py-2 text-[14px] font-semibold text-dtext transition-colors hover:bg-hover"
      >
        <RefreshCw size={15} className="text-link" />
        {isMe ? "Reconectar microfone" : "Reconectar áudio"}
      </button>

      {!isMe && (
        <div className="mt-2 space-y-0.5">
          <MenuItem
            icon={MessageSquare}
            onClick={() => {
              openDm(id);
              close();
            }}
          >
            Mensagem privada
          </MenuItem>
          {serverOnline && (
            <MenuItem
              icon={Phone}
              onClick={() => {
                close();
                startPrivateCall(id, false);
              }}
            >
              Ligar em chamada privada
            </MenuItem>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="mt-3 border-t border-active pt-3">
          <p className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-wide text-faint">
            <ShieldCheck size={13} className="text-accent" />
            Administrador
          </p>

          {inCall && (
            <>
              <MenuItem icon={MicOff} onClick={toggleServerMute}>
                {flags.serverMuted ? "Remover silêncio do servidor" : "Silenciar no servidor"}
              </MenuItem>
              <MenuItem icon={HeadphoneOff} onClick={toggleServerDeafen}>
                {flags.serverDeafened ? "Remover ensurdecer do servidor" : "Ensurdecer no servidor"}
              </MenuItem>
            </>
          )}

          {moveTargets.length > 0 && (
            <div className="px-1 pb-1 pt-1.5">
              <label htmlFor="menu-move" className="text-[12px] text-muted">
                {inCall ? "Mover para" : "Colocar na call"}
              </label>
              <select
                id="menu-move"
                value=""
                onChange={(e) => e.target.value && move(e.target.value)}
                className="mt-1 w-full rounded-md bg-input px-2.5 py-1.5 text-[13px] text-dtext outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="">Escolher canal…</option>
                {moveTargets.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {inCall && (
            <MenuItem icon={PhoneOff} danger onClick={disconnect}>
              Desconectar da call
            </MenuItem>
          )}

          {!isMe &&
            (confirmKick ? (
              <div className="mt-1 rounded-md bg-dnd/10 p-2 text-[12px]">
                <p>Expulsar {name} da sala?</p>
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmKick(false)}
                    className="px-2 py-1 font-semibold text-muted hover:text-dtext"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={kick}
                    className="rounded bg-dnd px-2.5 py-1 font-semibold text-white hover:opacity-90"
                  >
                    Expulsar
                  </button>
                </div>
              </div>
            ) : (
              <MenuItem icon={UserX} danger onClick={() => setConfirmKick(true)}>
                Expulsar da sala
              </MenuItem>
            ))}
        </div>
      )}
    </div>
  );
}
