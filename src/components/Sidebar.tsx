import { useState, type FormEvent, type MouseEvent } from "react";
import { HeadphoneOff, Lock, MicOff, PhoneCall, Plus, Settings, ShieldCheck, Volume2 } from "lucide-react";
import { useStore } from "../store";
import { useAdmin } from "../admin";
import { useFlagsFor, useMemberMenu, useRoster, useSpeaking } from "../hooks";
import type { Member, VoiceFlags } from "../types";
import Avatar from "./Avatar";
import Logo from "./Logo";
import { DmSidebarButton } from "./DmButton";

function SectionTitle({ children }: { children: string }) {
  return (
    <h3 className="px-2 pb-1.5 pt-5 text-[12px] font-bold uppercase tracking-wide text-faint">
      {children}
    </h3>
  );
}

function UserRow({
  member,
  flags,
  isMe,
  isAdmin,
  speaking = false,
  privateCall = false,
  onMenu,
}: {
  member: Member;
  flags: VoiceFlags;
  isMe: boolean;
  isAdmin: boolean;
  speaking?: boolean;
  privateCall?: boolean;
  onMenu: (e: MouseEvent<HTMLElement>) => void;
}) {
  return (
    <button
      type="button"
      onClick={onMenu}
      onContextMenu={onMenu}
      title="Botão direito: volume e opções"
      className="flex w-full items-center gap-2 rounded px-2 py-1 text-left transition-colors hover:bg-hover"
    >
      <Avatar member={member} size={24} speaking={speaking} />
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-[#dbdee1]">
        {isMe ? `${member.name} (você)` : member.name}
      </span>
      {isMe && isAdmin && (
        <span className="shrink-0 rounded bg-dnd px-1 text-[9px] font-bold uppercase leading-[15px] text-white">
          Admin
        </span>
      )}
      {privateCall && (
        <PhoneCall
          size={14}
          className="shrink-0 text-online"
          aria-label="Em chamada privada"
        />
      )}
      {flags.muted && (
        <MicOff
          size={15}
          className="shrink-0 text-dnd"
          aria-label={flags.serverMuted ? "Silenciado pelo admin" : "Microfone mutado"}
        />
      )}
      {flags.deafened && (
        <HeadphoneOff
          size={15}
          className="shrink-0 text-dnd"
          aria-label={flags.serverDeafened ? "Ensurdecido pelo admin" : "Ensurdecido"}
        />
      )}
    </button>
  );
}

export default function Sidebar() {
  const voiceChannels = useStore((s) => s.voiceChannels);
  const voiceUsers = useStore((s) => s.voiceUsers);
  const connectedVoiceId = useStore((s) => s.connectedVoiceId);
  const drawer = useStore((s) => s.drawer);
  const isAdmin = useAdmin((s) => s.authenticated);
  const setAdminView = useAdmin((s) => s.setView);
  const flagsFor = useFlagsFor();
  const isSpeaking = useSpeaking();
  const openMenu = useMemberMenu();
  const requestVoice = useStore((s) => s.requestVoice);
  const createVoice = useStore((s) => s.createVoice);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const { all, byId } = useRoster();

  const [name, setName] = useState("");
  const [password, setPassword] = useState("");

  // Only public calls are shown under "Canais de voz"; private 1:1 calls stay in "Na sala".
  const inPublicCall = new Set(
    Object.entries(voiceUsers)
      .filter(([id]) => !id.startsWith("priv:"))
      .flatMap(([, ids]) => ids)
  );
  const inPrivateCall = new Set(
    Object.entries(voiceUsers)
      .filter(([id]) => id.startsWith("priv:"))
      .flatMap(([, ids]) => ids)
  );
  const lounge = all.filter((m) => !inPublicCall.has(m.id) && m.status !== "offline" && !m.isBot);

  const onCreate = (e: FormEvent) => {
    e.preventDefault();
    createVoice(name, password);
    setName("");
    setPassword("");
  };

  return (
    <aside
      className={`${drawer ? "flex" : "hidden"} fixed inset-y-0 left-0 z-40 w-[254px] shrink-0 flex-col bg-side md:static md:z-auto md:flex`}
    >
      <div className="px-3 pt-4">
        <Logo />
        <form onSubmit={onCreate} className="mt-4 space-y-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={32}
            placeholder="Criar nova call..."
            className="w-full rounded bg-rail px-3 py-2 text-[14px] text-dtext placeholder-faint outline-none focus:ring-1 focus:ring-blurple"
          />
          <div className="flex gap-2">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Senha (opcional)"
              className="min-w-0 flex-1 rounded bg-rail px-3 py-2 text-[14px] text-dtext placeholder-faint outline-none focus:ring-1 focus:ring-blurple"
            />
            <button
              type="submit"
              aria-label="Criar call"
              title="Criar call"
              className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded bg-accent text-white transition-colors hover:bg-accent-hover"
            >
              <Plus size={20} strokeWidth={2.5} />
            </button>
          </div>
        </form>
        <DmSidebarButton />
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3">
        <SectionTitle>Canais de voz</SectionTitle>
        <div className="space-y-1">
          {voiceChannels.filter((ch) => !ch.private).map((ch) => {
            const connected = connectedVoiceId === ch.id;
            const ids = voiceUsers[ch.id] ?? [];
            return (
              <div key={ch.id}>
                <button
                  onClick={() => requestVoice(ch.id)}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[15px] font-semibold transition-colors hover:bg-hover ${
                    connected ? "text-online" : "text-[#dbdee1]"
                  }`}
                >
                  <Volume2 size={18} className="shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{ch.name}</span>
                  {ch.password && <Lock size={13} className="shrink-0 text-faint" />}
                </button>
                {ids.map((id) => {
                  const m = byId.get(id);
                  if (!m) return null;
                  return (
                    <UserRow
                      key={id}
                      member={m}
                      flags={flagsFor(id)}
                      isMe={id === "me"}
                      isAdmin={isAdmin}
                      speaking={isSpeaking(id)}
                      onMenu={openMenu(id)}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>

        <SectionTitle>Na sala</SectionTitle>
        <div className="space-y-0.5">
          {lounge.map((m) => {
            const inPrivate = inPrivateCall.has(m.id);
            return (
              <UserRow
                key={m.id}
                member={m}
                flags={inPrivate ? flagsFor(m.id) : {}}
                isMe={m.id === "me"}
                isAdmin={isAdmin}
                privateCall={inPrivate}
                speaking={inPrivate && isSpeaking(m.id)}
                onMenu={openMenu(m.id)}
              />
            );
          })}
        </div>
      </div>

      <div className="space-y-2 border-t border-rail p-3">
        {isAdmin && (
          <button
            onClick={() => setAdminView("panel")}
            className="flex w-full items-center justify-center gap-2 rounded bg-input py-2 text-[14px] font-semibold text-dtext transition-colors hover:bg-hover"
          >
            <ShieldCheck size={17} className="text-accent" />
            Painel admin
          </button>
        )}
        <button
          onClick={() => setSettingsOpen(true)}
          className="flex w-full items-center justify-center gap-2 rounded bg-accent py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover"
        >
          <Settings size={17} />
          Configurações
        </button>
      </div>
    </aside>
  );
}
