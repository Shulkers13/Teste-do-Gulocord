import { create } from "zustand";
import type {
  Attachment,
  Member,
  Message,
  TextChannel,
  VoiceChannel,
  VoiceFlags,
} from "./types";
import { ME, TEXT_CHANNELS, VOICE_CHANNELS } from "./data";
import { uid } from "./utils/format";
import { startMic, stopMic, updateLive, type MicOptions } from "./audio";
import { useSettings } from "./settings";
import { useAdmin } from "./admin";
import { useAuth } from "./auth";
import { playSound, unlockSoundEffects } from "./sounds";
import { dmChannel } from "./dm";
import { refreshScreenShareSenders } from "./rtc";
import { screenCaptureConstraints, screenShareProfile, type ScreenSharePreferences } from "./screenShare";
import {
  emitAdmin,
  emitCallDecline,
  emitCallStart,
  emitChat,
  emitCreateVoice,
  emitDeleteMessage,
  emitDeleteVoice,
  emitReaction,
  emitSpeaking,
  emitVoiceJoin,
  emitVoiceLeave,
  isOnline,
} from "./net";

/** Presence entry broadcast by the Socket.IO server. */
export interface ServerPresence {
  uid: string;
  name: string;
  color: string;
  avatar?: string | null;
  admin?: boolean;
  voice?: string | null;
  muted?: boolean;
  deafened?: boolean;
}

export interface ServerMessage {
  id: string;
  channel?: string;
  kind?: "text" | "system";
  authorId: string | null;
  authorName: string;
  authorColor: string;
  authorAvatar?: string | null;
  content: string;
  attachment?: Attachment | null;
  reactions?: Record<string, string[]>;
  ts: number;
}

export type View = "chat" | "call";

export interface ContextMenuState {
  id: string;
  x: number;
  y: number;
}

export interface IncomingCall {
  channel: string;
  from: string;
  name: string;
  color: string;
  avatar: string | null;
  video: boolean;
}

/** One row of the DM inbox. */
export interface DmSummary {
  channel: string;
  peerId: string;
  peerName: string;
  peerColor: string;
  peerAvatar: string | null;
  lastText: string;
  lastTs: number;
  lastFromMe: boolean;
  unread: number;
}

/** Account remembered from logins, online presence, chat history or server directory. */
export interface KnownAccount {
  id: string;
  name: string;
  color: string;
  avatar: string | null;
  lastSeen?: number;
}

export interface OutgoingCall {
  channel: string;
  peerId: string;
  video: boolean;
  /** Becomes true as soon as the other person picks up. */
  accepted: boolean;
}

interface Store {
  members: Member[];
  textChannels: TextChannel[];
  voiceChannels: VoiceChannel[];
  messages: Record<string, Message[]>;
  voiceUsers: Record<string, string[]>;
  flags: Record<string, VoiceFlags>;

  view: View;
  activeTextId: string;
  connectedVoiceId: string | null;
  unlocked: string[];
  passwordPromptId: string | null;
  settingsOpen: boolean;
  drawer: boolean;

  micMuted: boolean;
  deafened: boolean;
  camOn: boolean;
  screenOn: boolean;
  screenStarting: boolean;
  camStream: MediaStream | null;
  screenStream: MediaStream | null;
  hiddenScreenViews: string[];
  micStream: MediaStream | null;
  micLevel: number;
  previewing: boolean;

  toast: string | null;
  contextMenu: ContextMenuState | null;
  serverUid: string | null;
  serverOnline: boolean;
  dmPeerId: string | null;

  setServerIdentity: (uid: string | null) => void;
  setServerOnline: (online: boolean) => void;
  openDm: (peerId: string) => void;
  closeDm: () => void;

  knownAccounts: Record<string, KnownAccount>;
  rememberAccounts: (list: KnownAccount[]) => void;
  hydrateLocalDms: () => void;

  dmIndex: Record<string, DmSummary>;
  dmInboxOpen: boolean;
  setDmInboxOpen: (open: boolean) => void;
  applyDmList: (list: DmSummary[]) => void;
  /** Read markers (ms) per DM channel, sent to the server to count unread messages. */
  dmLastRead: () => Record<string, number>;

  incomingCall: IncomingCall | null;
  outgoingCall: OutgoingCall | null;
  startPrivateCall: (peerId: string, video?: boolean) => void;
  acceptCall: () => void;
  declineCall: () => void;
  setIncomingCall: (call: IncomingCall | null) => void;
  markCallAccepted: (channel: string) => void;
  /** Leaves a private call that the server ended (declined, missed, hung up). */
  endPrivateCall: (channel: string, message?: string) => void;
  applyPresence: (list: ServerPresence[]) => void;
  applyHistory: (list: ServerMessage[], channel?: string) => void;
  applyChat: (raw: ServerMessage) => void;
  applyServerReactions: (id: string, raw: Record<string, string[]>) => void;
  applyServerDeletion: (payload: { id: string; channel: string }) => void;
  applyServerChannels: (list: Array<{ id: string; name: string; password?: string; fixed?: boolean }>) => void;

  setView: (view: View) => void;
  setDrawer: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  openText: (id: string) => void;
  requestVoice: (id: string) => void;
  joinVoice: (id: string) => void;
  leaveVoice: () => void;
  submitPassword: (id: string, password: string) => boolean;
  closePasswordPrompt: () => void;
  createVoice: (name: string, password: string) => void;
  addVoiceChannel: (name: string, password: string) => string | null;
  createServerChannel: (name: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  removeVoiceChannel: (id: string) => void;
  sendMessage: (content: string, attachment?: Attachment, channel?: string) => void;
  receive: (channelId: string, authorId: string, content: string) => void;
  toggleReaction: (messageId: string, emoji: string) => void;
  deleteMessage: (messageId: string, channel?: string) => void;
  resetSession: () => void;
  toggleMic: () => void;
  toggleDeafen: () => void;
  toggleCam: () => Promise<void>;
  toggleScreen: () => Promise<void>;
  toggleScreenView: (ownerId: string) => void;
  setScreenSharePreferences: (patch: Partial<ScreenSharePreferences>) => void;
  startPreview: () => void;
  stopPreview: () => void;
  restartMic: () => Promise<void>;
  applyLive: () => void;
  showToast: (msg: string) => void;

  openContextMenu: (id: string, x: number, y: number) => void;
  closeContextMenu: () => void;
  setServerMute: (id: string, on: boolean) => void;
  setServerDeafen: (id: string, on: boolean) => void;
  moveToVoice: (id: string, channelId: string) => void;
  disconnectFromVoice: (id: string) => void;
  kickMember: (id: string) => void;
}

function stopStream(s: MediaStream | null) {
  s?.getTracks().forEach((t) => t.stop());
}

const isAdmin = () => useAdmin.getState().authenticated;

/* ------------------------- DM read markers (local) ------------------------ */
const KNOWN_ACCOUNTS_KEY = "gulocord-known-accounts";
const LOCAL_DMS_KEY = "gulocord-local-dms";

/** Current account identifier for DM channels (server uid when online, local session id otherwise). */
export function activeDmUid(serverUid: string | null): string {
  return serverUid ?? useAuth.getState().sessionUserId ?? "local";
}

function loadKnownAccounts(): Record<string, KnownAccount> {
  try {
    const raw = JSON.parse(localStorage.getItem(KNOWN_ACCOUNTS_KEY) ?? "{}");
    return raw && typeof raw === "object" ? (raw as Record<string, KnownAccount>) : {};
  } catch {
    return {};
  }
}

function saveKnownAccounts(accounts: Record<string, KnownAccount>) {
  try {
    localStorage.setItem(KNOWN_ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Storage unavailable.
  }
}

interface StoredLocalDm {
  id: string;
  authorId: string;
  content: string;
  ts: number;
  attachment?: Attachment;
}

function loadLocalDmStore(): Record<string, StoredLocalDm[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_DMS_KEY) ?? "{}");
    return raw && typeof raw === "object" ? (raw as Record<string, StoredLocalDm[]>) : {};
  } catch {
    return {};
  }
}

function saveLocalDmStore(data: Record<string, StoredLocalDm[]>) {
  try {
    localStorage.setItem(LOCAL_DMS_KEY, JSON.stringify(data));
  } catch {
    // Storage unavailable or quota exceeded.
  }
}

function resolveAccountMeta(
  peerId: string,
  members: Member[],
  knownAccounts: Record<string, KnownAccount>
): { name: string; color: string; avatar: string | null } | null {
  const online = members.find((m) => m.id === peerId);
  if (online) return { name: online.name, color: online.color, avatar: online.avatar ?? null };
  const known = knownAccounts[peerId];
  if (known) return { name: known.name, color: known.color, avatar: known.avatar ?? null };
  const authUser = useAuth.getState().users.find(
    (u) => u.id === peerId || (u.server && u.id.replace(/^s:/, "") === peerId)
  );
  if (authUser) return { name: authUser.name, color: authUser.color, avatar: authUser.avatar ?? null };
  return null;
}

const readKey = (uid: string | null) => `gulocord-dm-read:${activeDmUid(uid)}`;

function loadRead(uid: string | null): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(readKey(uid)) ?? "{}");
    return raw && typeof raw === "object" ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function saveRead(uid: string | null, channel: string, ts = Date.now()) {
  try {
    const all = loadRead(uid);
    all[channel] = ts;
    localStorage.setItem(readKey(uid), JSON.stringify(all));
  } catch {
    // Storage unavailable: unread counters just reset on reload.
  }
}

/** Inbox preview for a message (text, attachment name or call notice). */
const previewText = (content: string, attachment?: Attachment | null) =>
  content.trim().slice(0, 140) ||
  (attachment?.kind === "audio" ? "🎤 Mensagem de voz" : attachment ? `📎 ${attachment.name}` : "");

/** The other participant of a DM channel "dm:<a>:<b>". */
const dmPeerOf = (channel: string, meUid: string | null) => {
  const me = activeDmUid(meUid);
  return channel.slice(3).split(":").find((p) => p !== me) ?? null;
};

const CHANNELS_KEY = "gulocord-voice-channels";

function readVoiceChannels(): VoiceChannel[] {
  try {
    const saved = localStorage.getItem(CHANNELS_KEY);
    if (!saved) return VOICE_CHANNELS;
    const channels: unknown = JSON.parse(saved);
    if (
      Array.isArray(channels) &&
      channels.every(
        (ch) =>
          typeof ch.id === "string" &&
          typeof ch.name === "string" &&
          ch.type === "voice" &&
          (ch.password === undefined || typeof ch.password === "string")
      )
    ) {
      return channels;
    }
  } catch {
    // Storage can be unavailable in private browsing or file previews.
  }
  return VOICE_CHANNELS;
}

function saveVoiceChannels(channels: VoiceChannel[]) {
  try {
    localStorage.setItem(CHANNELS_KEY, JSON.stringify(channels));
  } catch {
    // The channels still work for the current tab if storage is unavailable.
  }
}

const initialChannels = readVoiceChannels();

const emptyVoiceUsers = (channels: VoiceChannel[]): Record<string, string[]> =>
  Object.fromEntries(channels.map((channel) => [channel.id, []]));

/** Moves a person out of every voice channel and into `channelId` (or nowhere when null). */
function placeUser(vu: Record<string, string[]>, userId: string, channelId: string | null) {
  const out: Record<string, string[]> = {};
  for (const [key, ids] of Object.entries(vu)) out[key] = ids.filter((id) => id !== userId);
  if (channelId) out[channelId] = [...(out[channelId] ?? []), userId];
  return out;
}

/** Local mode only: remove calls created by users as soon as they are empty. */
function pruneLocalChannels(vu: Record<string, string[]>, channels: VoiceChannel[]) {
  const fixed = new Set(VOICE_CHANNELS.map((c) => c.id));
  return channels.filter((c) => fixed.has(c.id) || (vu[c.id]?.length ?? 0) > 0);
}

const optsFromSettings = (): MicOptions => {
  const s = useSettings.getState();
  return {
    deviceId: s.inputId,
    noise: s.noiseMode,
    aggr: s.noiseAggr,
    sens: s.noiseSens,
    listen: s.listenMic,
    outputId: s.outputId,
  };
};

let toastTimer: number | undefined;

export const useStore = create<Store>((set, get) => {
  const applyMic = () => {
    const { micStream, micMuted, deafened, flags } = get();
    const server = flags.me ?? {};
    const live = !micMuted && !deafened && !server.serverMuted && !server.serverDeafened;
    micStream?.getAudioTracks().forEach((t) => (t.enabled = live));
  };

  let lastSentSpeaking: boolean | null = null;
  const publishSpeaking = (lvl: number) => {
    const st = get();
    const f = st.flags.me ?? {};
    const muted = st.micMuted || st.deafened || f.serverMuted || f.serverDeafened;
    const speaking = !!st.connectedVoiceId && !muted && lvl > 0.04;
    if (isOnline() && speaking !== lastSentSpeaking) {
      lastSentSpeaking = speaking;
      emitSpeaking(speaking);
    }
  };

  /**
   * Keeps the DM inbox in sync with every private message (sent, received or
   * call notice). Counts unread messages and notifies when the DM is closed.
   */
  const updateDmIndex = (
    channel: string,
    message: Message,
    raw: ServerMessage | null,
    local: boolean
  ) => {
    const st = get();
    const peerId = dmPeerOf(channel, st.serverUid);
    if (!peerId) return;
    const prev = st.dmIndex[channel];
    // Echo of a message we already counted (local send, then server confirmation).
    const duplicate = !local && prev && prev.lastTs >= message.ts && message.authorId === "me";
    if (duplicate) return;

    const resolved = resolveAccountMeta(peerId, st.members, st.knownAccounts);
    const fromPeer = message.authorId !== "me";
    const peerName =
      resolved?.name ?? prev?.peerName ?? (fromPeer && raw?.authorId ? raw.authorName : "Usuário");
    const isOpen = st.dmPeerId === peerId;
    const isSystem = message.kind === "system";

    const summary: DmSummary = {
      channel,
      peerId,
      peerName,
      peerColor: resolved?.color ?? prev?.peerColor ?? (fromPeer && raw ? raw.authorColor : "#5865f2"),
      peerAvatar: resolved?.avatar ?? prev?.peerAvatar ?? (fromPeer && raw ? (raw.authorAvatar ?? null) : null),
      lastText: previewText(message.content, message.attachment),
      lastTs: message.ts,
      lastFromMe: !fromPeer,
      unread: isOpen || !fromPeer ? 0 : (prev?.unread ?? 0) + 1,
    };
    set((s) => ({ dmIndex: { ...s.dmIndex, [channel]: summary } }));

    if (isOpen) {
      saveRead(st.serverUid, channel);
    } else if (fromPeer && !isSystem && !local) {
      get().showToast(`Nova mensagem de ${peerName}`);
    }
  };

  /** Removes a message locally and refreshes the DM preview when needed. */
  const removeStoredMessage = (channel: string, messageId: string) => {
    const st = get();
    const current = st.messages[channel] ?? [];
    if (!current.some((m) => m.id === messageId)) return false;

    const remaining = current.filter((m) => m.id !== messageId);
    set((s) => ({ messages: { ...s.messages, [channel]: remaining } }));

    if (!channel.startsWith("dm:")) return true;
    const summary = get().dmIndex[channel];
    if (!summary) return true;

    const latest = remaining.filter((m) => m.kind !== "system").at(-1);
    if (!latest) {
      set((s) => {
        const dmIndex = { ...s.dmIndex };
        delete dmIndex[channel];
        return { dmIndex };
      });
      return true;
    }

    set((s) => ({
      dmIndex: {
        ...s.dmIndex,
        [channel]: {
          ...summary,
          lastText: previewText(latest.content, latest.attachment),
          lastTs: latest.ts,
          lastFromMe: latest.authorId === "me",
          unread: s.dmPeerId === summary.peerId ? 0 : summary.unread,
        },
      },
    }));
    return true;
  };

  /** Adds the hidden 1:1 call channel locally so the call screen can render it. */
  const ensurePrivateChannel = (channel: string, peerId: string, peerName: string) => {
    if (get().voiceChannels.some((c) => c.id === channel)) return;
    set((st) => ({
      voiceChannels: [
        ...st.voiceChannels,
        { id: channel, name: `Chamada com ${peerName}`, type: "voice", private: true, peerId },
      ],
      voiceUsers: { ...st.voiceUsers, [channel]: st.voiceUsers[channel] ?? [] },
      unlocked: [...new Set([...st.unlocked, channel])],
    }));
  };

  const dropPrivateChannel = (channel: string) => {
    if (!get().voiceChannels.some((c) => c.id === channel && c.private)) return;
    set((st) => {
      const voiceUsers = { ...st.voiceUsers };
      delete voiceUsers[channel];
      return {
        voiceChannels: st.voiceChannels.filter((c) => c.id !== channel),
        voiceUsers,
        unlocked: st.unlocked.filter((id) => id !== channel),
      };
    });
  };

  const acquireMic = async () => {
    if (get().micStream) return;
    try {
      const stream = await startMic(optsFromSettings(), (lvl) => {
        set({ micLevel: lvl });
        publishSpeaking(lvl);
      });
      if (!stream) return; // substituído por outra chamada
      if (!get().previewing && !get().connectedVoiceId) {
        stopMic();
        set({ micLevel: 0 });
        return;
      }
      set({ micStream: stream });
      applyMic();
    } catch (err) {
      set({ micLevel: 0 });
      const name = err instanceof DOMException ? err.name : "";
      const message =
        !window.isSecureContext || !navigator.mediaDevices?.getUserMedia
          ? "O microfone exige HTTPS e permissão do navegador. Abra o GuloCord por uma conexão segura."
          : name === "NotAllowedError" || name === "SecurityError"
            ? "A permissão do microfone foi bloqueada. Libere o microfone nas configurações do navegador e tente novamente."
            : name === "NotFoundError"
              ? "Nenhum microfone foi encontrado. Conecte ou selecione um dispositivo nas configurações."
              : name === "NotReadableError" || name === "AbortError"
                ? "O microfone está ocupado ou indisponível. Feche outros aplicativos que estejam usando-o."
                : err instanceof Error
                  ? err.message
                  : "Não foi possível iniciar o microfone. Verifique as permissões do navegador.";
      get().showToast(message);
    }
  };

  let screenRequest = 0;
  let screenChange = 0;
  let screenUpdates = Promise.resolve();

  const stopScreenShare = () => {
    screenRequest++;
    stopStream(get().screenStream);
  };

  const updateActiveScreenShare = () => {
    const stream = get().screenStream;
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    const change = ++screenChange;
    const isCurrent = () => change === screenChange && get().screenStream === stream && track.readyState === "live";
    // Serialize changes so a slower browser cannot apply an old selection last.
    screenUpdates = screenUpdates.then(async () => {
      if (!isCurrent()) return;
      const profile = screenShareProfile(useSettings.getState());
      try {
        if ("contentHint" in track) track.contentHint = profile.fps === 60 ? "motion" : "detail";
        await track.applyConstraints(screenCaptureConstraints(profile));
      } catch {
        if (isCurrent()) get().showToast("O navegador limitou a captura. A transmissão continua ativa.");
      }
      if (isCurrent()) refreshScreenShareSenders();
    });
  };

  return {
    members: [ME],
    textChannels: TEXT_CHANNELS,
    voiceChannels: initialChannels,
    messages: { geral: [] },
    voiceUsers: emptyVoiceUsers(initialChannels),
    flags: {},

    view: "chat",
    activeTextId: "geral",
    connectedVoiceId: null,
    unlocked: [],
    passwordPromptId: null,
    settingsOpen: false,
    drawer: false,

    micMuted: false,
    deafened: false,
    camOn: false,
    screenOn: false,
    screenStarting: false,
    camStream: null,
    screenStream: null,
    hiddenScreenViews: [],
    micStream: null,
    micLevel: 0,
    previewing: false,

    toast: null,
    contextMenu: null,
    serverUid: null,
    serverOnline: false,
    dmPeerId: null,

    setServerIdentity: (uid) => set({ serverUid: uid }),
    setServerOnline: (online) => set({ serverOnline: online }),
    openDm: (peerId) => {
      const st = get();
      const channel = dmChannel(activeDmUid(st.serverUid), peerId);
      saveRead(st.serverUid, channel);
      if (!isOnline()) {
        get().hydrateLocalDms();
      }
      set((cur) => ({
        dmPeerId: peerId,
        dmInboxOpen: false,
        contextMenu: null,
        dmIndex: cur.dmIndex[channel]
          ? { ...cur.dmIndex, [channel]: { ...cur.dmIndex[channel], unread: 0 } }
          : cur.dmIndex,
      }));
    },
    closeDm: () => set({ dmPeerId: null }),

    knownAccounts: loadKnownAccounts(),
    rememberAccounts: (list) => {
      if (!list.length) return;
      set((st) => {
        let changed = false;
        const next = { ...st.knownAccounts };
        for (const acc of list) {
          if (!acc.id || acc.id === "me" || acc.id === "sistema") continue;
          const prev = next[acc.id];
          const avatar = acc.avatar ?? prev?.avatar ?? null;
          const lastSeen = Math.max(acc.lastSeen ?? 0, prev?.lastSeen ?? 0) || Date.now();
          if (
            !prev ||
            prev.name !== acc.name ||
            prev.color !== acc.color ||
            prev.avatar !== avatar ||
            (acc.lastSeen && acc.lastSeen > (prev.lastSeen ?? 0))
          ) {
            next[acc.id] = {
              id: acc.id,
              name: acc.name,
              color: acc.color || prev?.color || "#5865f2",
              avatar,
              lastSeen,
            };
            changed = true;
          }
        }
        if (!changed) return st;
        saveKnownAccounts(next);
        return { knownAccounts: next };
      });
    },

    hydrateLocalDms: () => {
      if (isOnline()) return;
      const st = get();
      const meId = activeDmUid(st.serverUid);
      const stored = loadLocalDmStore();
      const readMap = loadRead(st.serverUid);
      const nextMessages: Record<string, Message[]> = { ...st.messages };
      const nextDmIndex: Record<string, DmSummary> = { ...st.dmIndex };
      let changed = false;

      for (const [channel, rawList] of Object.entries(stored)) {
        if (!channel.startsWith("dm:")) continue;
        const parts = channel.slice(3).split(":");
        if (parts.length !== 2 || !parts.includes(meId)) continue;
        const peerId = parts.find((p) => p !== meId);
        if (!peerId) continue;

        const mapped: Message[] = rawList.map((m) => ({
          id: m.id,
          authorId: m.authorId === meId ? "me" : m.authorId,
          content: m.content,
          ts: m.ts,
          attachment: m.attachment,
        }));
        nextMessages[channel] = mapped;

        const latest = mapped.at(-1);
        if (latest) {
          const meta = resolveAccountMeta(peerId, st.members, st.knownAccounts);
          const lastReadTs = readMap[channel] ?? 0;
          const isOpen = st.dmPeerId === peerId;
          const unread = isOpen
            ? 0
            : mapped.filter((m) => m.authorId !== "me" && m.ts > lastReadTs).length;
          nextDmIndex[channel] = {
            channel,
            peerId,
            peerName: meta?.name ?? nextDmIndex[channel]?.peerName ?? "Usuário",
            peerColor: meta?.color ?? nextDmIndex[channel]?.peerColor ?? "#5865f2",
            peerAvatar: meta?.avatar ?? nextDmIndex[channel]?.peerAvatar ?? null,
            lastText: previewText(latest.content, latest.attachment),
            lastTs: latest.ts,
            lastFromMe: latest.authorId === "me",
            unread,
          };
        }
        changed = true;
      }

      if (changed) {
        set({ messages: nextMessages, dmIndex: nextDmIndex });
      }
    },

    dmIndex: {},
    dmInboxOpen: false,
    setDmInboxOpen: (open) => set({ dmInboxOpen: open, contextMenu: null }),

    applyDmList: (list) => {
      get().rememberAccounts(
        list.map((c) => ({
          id: c.peerId,
          name: c.peerName,
          color: c.peerColor,
          avatar: c.peerAvatar ?? null,
          lastSeen: c.lastTs,
        }))
      );
      set((st) => {
        const next: Record<string, DmSummary> = { ...st.dmIndex };
        for (const c of list) {
          const current = next[c.channel];
          // Keep live updates that are newer than the server snapshot.
          if (current && current.lastTs > c.lastTs) continue;
          const open = st.dmPeerId === c.peerId;
          next[c.channel] = { ...c, unread: open ? 0 : c.unread };
        }
        return { dmIndex: next };
      });
    },

    dmLastRead: () => loadRead(get().serverUid),

    incomingCall: null,
    outgoingCall: null,

    startPrivateCall: (peerId, video = false) => {
      if (!isOnline()) {
        get().showToast("Conecte ao servidor para ligar para alguém.");
        return;
      }
      const peer = get().members.find((m) => m.id === peerId);
      if (!peer) return;
      if (get().outgoingCall) {
        get().showToast("Você já está ligando para alguém.");
        return;
      }
      unlockSoundEffects();
      emitCallStart(peerId, video, (res) => {
        if (!res?.ok || !res.channel) {
          get().showToast(res?.error || "Não foi possível ligar agora.");
          return;
        }
        const channel = res.channel;
        ensurePrivateChannel(channel, peerId, peer.name);
        set({
          outgoingCall: { channel, peerId, video, accepted: false },
          dmPeerId: null,
          contextMenu: null,
        });
        get().joinVoice(channel);
        if (video && !get().camOn) void get().toggleCam();
      });
    },

    acceptCall: () => {
      const call = get().incomingCall;
      if (!call) return;
      ensurePrivateChannel(call.channel, call.from, call.name);
      set({ incomingCall: null, dmPeerId: null });
      get().joinVoice(call.channel);
      if (call.video && !get().camOn) void get().toggleCam();
    },

    declineCall: () => {
      const call = get().incomingCall;
      if (!call) return;
      emitCallDecline(call.channel);
      set({ incomingCall: null });
    },

    setIncomingCall: (call) => set({ incomingCall: call }),

    markCallAccepted: (channel) => {
      const out = get().outgoingCall;
      if (out?.channel === channel) set({ outgoingCall: { ...out, accepted: true } });
    },

    endPrivateCall: (channel, message) => {
      const st = get();
      if (st.outgoingCall?.channel === channel) set({ outgoingCall: null });
      if (st.connectedVoiceId === channel) {
        get().leaveVoice();
      } else {
        dropPrivateChannel(channel);
      }
      if (message) get().showToast(message);
    },

    applyPresence: (list) => {
      const meUid = get().serverUid;
      const mapped: Member[] = list.map((p) => ({
        id: p.uid === meUid ? "me" : p.uid,
        name: p.name,
        color: p.color,
        avatar: p.avatar ?? null,
        status: "online",
      }));
      if (meUid && !mapped.some((m) => m.id === "me")) mapped.unshift({ ...ME, id: "me" });
      const voiceUsers: Record<string, string[]> = Object.fromEntries(
        get().voiceChannels.map((c) => [c.id, []])
      );
      const flags: Record<string, VoiceFlags> = {};
      for (const p of list) {
        const id = p.uid === meUid ? "me" : p.uid;
        if (p.voice) voiceUsers[p.voice] = [...(voiceUsers[p.voice] ?? []), id];
        flags[id] = { serverMuted: !!p.muted, serverDeafened: !!p.deafened };
      }
      set({ members: mapped, voiceUsers, flags });
      get().rememberAccounts(
        list
          .filter((p) => p.uid !== meUid)
          .map((p) => ({
            id: p.uid,
            name: p.name,
            color: p.color,
            avatar: p.avatar ?? null,
            lastSeen: Date.now(),
          }))
      );
    },

    applyHistory: (list, channel = "geral") => {
      const meUid = get().serverUid;
      const seenAuthors: KnownAccount[] = [];
      for (const m of list) {
        if (m.kind !== "system" && m.authorId && m.authorId !== meUid) {
          seenAuthors.push({
            id: m.authorId,
            name: m.authorName,
            color: m.authorColor,
            avatar: m.authorAvatar ?? null,
            lastSeen: m.ts,
          });
        }
      }
      if (seenAuthors.length) get().rememberAccounts(seenAuthors);
      const mapped: Message[] = list.map((m) => ({
        id: m.id,
        authorId: m.authorId === meUid ? "me" : (m.authorId ?? "sistema"),
        content: m.content,
        ts: m.ts,
        attachment: m.attachment ?? undefined,
        kind: m.kind === "system" ? "system" : "text",
        reactions: Object.entries(m.reactions ?? {}).map(([emoji, users]) => ({
          emoji,
          count: users.length,
          byMe: !!meUid && users.includes(meUid),
        })),
      }));
      set((st) => ({ messages: { ...st.messages, [channel]: mapped } }));
    },

    applyChat: (raw) => {
      const meUid = get().serverUid;
      const authorId = raw.authorId === meUid ? "me" : (raw.authorId ?? "sistema");
      const channel = raw.channel ?? "geral";
      const isNew = !get().messages[channel]?.some((message) => message.id === raw.id);
      const message: Message = {
        id: raw.id,
        authorId,
        content: raw.content,
        ts: raw.ts,
        attachment: raw.attachment ?? undefined,
        kind: raw.kind === "system" ? "system" : "text",
        reactions: Object.entries(raw.reactions ?? {}).map(([emoji, users]) => ({
          emoji,
          count: users.length,
          byMe: !!meUid && users.includes(meUid),
        })),
      };
      set((st) => {
        const current = st.messages[channel] ?? [];
        // Marcadores de sistema não criam um "membro fantasma".
        const isSystem = message.kind === "system";
        const members =
          isSystem || st.members.some((m) => m.id === authorId)
            ? st.members
            : [
                ...st.members,
                {
                  id: authorId,
                  name: raw.authorName,
                  color: raw.authorColor,
                  avatar: raw.authorAvatar ?? null,
                  status: "online" as const,
                },
              ];
        return {
          members,
          messages: {
            ...st.messages,
            [channel]: isNew ? [...current, message] : current.map((m) => (m.id === message.id ? message : m)),
          },
        };
      });

      if (raw.authorId && authorId !== "me" && message.kind !== "system") {
        get().rememberAccounts([
          {
            id: raw.authorId,
            name: raw.authorName,
            color: raw.authorColor,
            avatar: raw.authorAvatar ?? null,
            lastSeen: raw.ts,
          },
        ]);
      }

      if (!isNew) return;
      if (channel.startsWith("dm:")) updateDmIndex(channel, message, raw, false);
      if (raw.authorId && authorId !== "me" && message.kind !== "system") playSound("message");
    },

    applyServerChannels: (list) => {
      const publicChannels: VoiceChannel[] = list.map((c) => ({
        id: c.id,
        name: c.name,
        type: "voice",
        password: c.password || undefined,
      }));
      // Private 1:1 calls are not part of the public list: keep them locally.
      const privateChannels = get().voiceChannels.filter((c) => c.private);
      const channels = [...publicChannels, ...privateChannels];
      const ids = new Set(channels.map((c) => c.id));
      set((st) => ({
        voiceChannels: channels,
        // Preserve who is in each call; presence will refresh this right after.
        voiceUsers: Object.fromEntries(
          channels.map((c) => [
            c.id,
            (st.voiceUsers[c.id] ?? []).filter((u) => u !== "me" || st.connectedVoiceId === c.id),
          ])
        ),
        unlocked: st.unlocked.filter((id) => ids.has(id)),
      }));
    },

    applyServerReactions: (id, raw) => {
      const meUid = get().serverUid;
      set((st) => ({
        messages: {
          ...st.messages,
          geral: (st.messages.geral ?? []).map((m) =>
            m.id === id
              ? {
                  ...m,
                  reactions: Object.entries(raw).map(([emoji, users]) => ({
                    emoji,
                    count: users.length,
                    byMe: !!meUid && users.includes(meUid),
                  })),
                }
              : m
          ),
        },
      }));
    },

    applyServerDeletion: (payload: { id: string; channel: string }) => {
      removeStoredMessage(payload.channel || "geral", payload.id);
    },

    setView: (view) => set({ view }),
    setDrawer: (drawer) => set({ drawer }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

    openText: (id) => set({ activeTextId: id, view: "chat", drawer: false }),

    requestVoice: (id) => {
      const st = get();
      const ch = st.voiceChannels.find((c) => c.id === id);
      if (!ch) return;
      if (st.connectedVoiceId === id) {
        set({ view: "call", drawer: false });
        return;
      }
      if (ch.password && !st.unlocked.includes(id)) {
        set({ passwordPromptId: id });
        return;
      }
      get().joinVoice(id);
    },

    joinVoice: (id) => {
      const st = get();
      const ch = st.voiceChannels.find((c) => c.id === id);
      if (!ch) return;
      if (st.connectedVoiceId === id) {
        set({ view: "call", drawer: false });
        return;
      }
      // Switching away from a private call hangs it up.
      const previous = st.voiceChannels.find((c) => c.id === st.connectedVoiceId);
      const nextUsers = placeUser(st.voiceUsers, "me", id);
      let nextChannels = isOnline()
        ? st.voiceChannels
        : pruneLocalChannels(nextUsers, st.voiceChannels);
      if (previous?.private && previous.id !== id) {
        nextChannels = nextChannels.filter((c) => c.id !== previous.id);
      }
      if (!isOnline()) saveVoiceChannels(nextChannels);
      const switchingCalls = st.connectedVoiceId !== null;
      if (switchingCalls) stopScreenShare();
      set({
        voiceUsers: nextUsers,
        voiceChannels: nextChannels,
        connectedVoiceId: id,
        hiddenScreenViews: [],
        ...(switchingCalls ? { screenOn: false, screenStream: null, screenStarting: false } : {}),
        view: "call",
        drawer: false,
        passwordPromptId: null,
        outgoingCall: st.outgoingCall?.channel === id ? st.outgoingCall : null,
      });
      if (!ch.private || st.outgoingCall?.channel !== id) playSound("join");
      if (!ch.private) get().showToast(`Você entrou em ${ch.name}`);
      lastSentSpeaking = null;
      if (isOnline()) emitVoiceJoin(id);
      void acquireMic();
    },

    leaveVoice: () => {
      const st = get();
      if (!st.connectedVoiceId) return;
      stopStream(st.camStream);
      stopScreenShare();
      stopMic();
      if (isOnline()) emitVoiceLeave();
      lastSentSpeaking = null;
      const leaving = st.voiceChannels.find((c) => c.id === st.connectedVoiceId);
      const nextUsers = placeUser(st.voiceUsers, "me", null);
      let nextChannels = isOnline()
        ? st.voiceChannels
        : pruneLocalChannels(nextUsers, st.voiceChannels);
      if (leaving?.private) {
        nextChannels = nextChannels.filter((c) => c.id !== leaving.id);
        delete nextUsers[leaving.id];
      }
      if (!isOnline()) saveVoiceChannels(nextChannels);
      set({
        voiceUsers: nextUsers,
        voiceChannels: nextChannels,
        outgoingCall: null,
        connectedVoiceId: null,
        view: "chat",
        camOn: false,
        screenOn: false,
        screenStarting: false,
        camStream: null,
        screenStream: null,
        hiddenScreenViews: [],
        micStream: null,
        micLevel: 0,
      });
      playSound("leave");
      get().showToast(leaving?.private ? "Chamada encerrada" : "Você saiu da call");
    },

    submitPassword: (id, password) => {
      const ch = get().voiceChannels.find((c) => c.id === id);
      if (!ch) return false;
      if (ch.password && ch.password !== password) {
        get().showToast("Senha incorreta.");
        return false;
      }
      set((st) => ({ unlocked: [...st.unlocked, id] }));
      get().joinVoice(id);
      return true;
    },

    closePasswordPrompt: () => set({ passwordPromptId: null }),

    createVoice: (name, password) => {
      const label = name.trim() || `Nova call ${get().voiceChannels.length + 1}`;
      if (isOnline()) {
        emitCreateVoice(label, password, (res) => {
          if (!res?.ok || !res.channel) {
            get().showToast(res?.error || "Não foi possível criar a call.");
            return;
          }
          const channel = res.channel;
          // The server broadcasts the channel list before the ack, but be defensive.
          if (!get().voiceChannels.some((c) => c.id === channel.id)) {
            set((st) => ({
              voiceChannels: [
                ...st.voiceChannels,
                { id: channel.id, name: channel.name, type: "voice", password: password.trim() || undefined },
              ],
              voiceUsers: { ...st.voiceUsers, [channel.id]: [] },
            }));
          }
          set((st) => ({ unlocked: [...new Set([...st.unlocked, channel.id])] }));
          get().joinVoice(channel.id);
        });
        return;
      }
      const id = get().addVoiceChannel(label, password);
      if (id) get().joinVoice(id);
      else get().showToast("Já existe uma call com esse nome.");
    },

    createServerChannel: (name, password) =>
      new Promise((resolve) => {
        if (!isOnline()) return resolve({ ok: false, error: "Sem conexão com o servidor." });
        emitCreateVoice(name, password, (res) => {
          resolve({ ok: !!res?.ok, error: res?.error });
        });
      }),

    addVoiceChannel: (name, password) => {
      const label = name.trim();
      if (
        !label ||
        get().voiceChannels.some((ch) => ch.name.toLowerCase() === label.toLowerCase())
      ) {
        return null;
      }
      const id = `voz-${uid()}`;
      const ch: VoiceChannel = {
        id,
        name: label,
        type: "voice",
        password: password.trim() || undefined,
      };
      const channels = [...get().voiceChannels, ch];
      set((st) => ({
        voiceChannels: channels,
        voiceUsers: { ...st.voiceUsers, [id]: [] },
        unlocked: [...st.unlocked, id],
      }));
      saveVoiceChannels(channels);
      return id;
    },

    removeVoiceChannel: (id) => {
      if (!useAdmin.getState().authenticated) return;
      if (!get().voiceChannels.some((ch) => ch.id === id)) return;
      if (isOnline()) {
        emitDeleteVoice(id);
        return;
      }
      if (get().connectedVoiceId === id) get().leaveVoice();
      const channels = get().voiceChannels.filter((ch) => ch.id !== id);
      set((st) => {
        const voiceUsers = { ...st.voiceUsers };
        delete voiceUsers[id];
        return {
          voiceChannels: channels,
          voiceUsers,
          unlocked: st.unlocked.filter((unlockedId) => unlockedId !== id),
          passwordPromptId: st.passwordPromptId === id ? null : st.passwordPromptId,
        };
      });
      saveVoiceChannels(channels);
    },

    sendMessage: (content, attachment, channel) => {
      const channelId = channel ?? get().activeTextId;
      if (!content && !attachment) return;
      const id = uid();
      const msg: Message = { id, authorId: "me", content, ts: Date.now(), attachment };
      set((st) => ({
        messages: { ...st.messages, [channelId]: [...(st.messages[channelId] ?? []), msg] },
      }));
      if (channelId.startsWith("dm:")) {
        updateDmIndex(channelId, msg, null, true);
        if (!isOnline()) {
          const meId = activeDmUid(get().serverUid);
          const stored = loadLocalDmStore();
          stored[channelId] = [
            ...(stored[channelId] ?? []),
            { id: msg.id, authorId: meId, content: msg.content, ts: msg.ts, attachment: msg.attachment },
          ];
          saveLocalDmStore(stored);
        }
      }
      if (isOnline() && (channelId === "geral" || channelId.startsWith("dm:"))) {
        emitChat(content, attachment ?? null, id, channelId);
      }
    },

    receive: (channelId, authorId, content) => {
      if (authorId !== "me") playSound("message");
      set((st) => ({
        messages: {
          ...st.messages,
          [channelId]: [
            ...(st.messages[channelId] ?? []),
            { id: uid(), authorId, content, ts: Date.now() },
          ],
        },
      }));
    },

    deleteMessage: (messageId, channel) => {
      const channelId = channel ?? get().activeTextId;
      const message = (get().messages[channelId] ?? []).find((m) => m.id === messageId);
      if (!message || message.kind === "system") return;

      if (message.authorId !== "me" && !isAdmin()) {
        get().showToast("Você só pode apagar as suas mensagens.");
        return;
      }

      removeStoredMessage(channelId, messageId);
      if (!isOnline() && channelId.startsWith("dm:")) {
        const stored = loadLocalDmStore();
        if (stored[channelId]) {
          stored[channelId] = stored[channelId].filter((m) => m.id !== messageId);
          saveLocalDmStore(stored);
        }
      }

      if (isOnline() && (channelId === "geral" || channelId.startsWith("dm:"))) {
        emitDeleteMessage(messageId, channelId, (res) => {
          if (!res?.ok) {
            get().showToast(res?.error || "Não foi possível apagar a mensagem.");
          }
        });
      }
    },

    toggleReaction: (messageId, emoji) => {
      if (isOnline()) {
        emitReaction(messageId, emoji);
        return;
      }
      set((st) => {
        const cid = st.activeTextId;
        const list = (st.messages[cid] ?? []).map((m) => {
          if (m.id !== messageId) return m;
          const reactions = [...(m.reactions ?? [])];
          const idx = reactions.findIndex((r) => r.emoji === emoji);
          if (idx === -1) {
            reactions.push({ emoji, count: 1, byMe: true });
          } else {
            const r = reactions[idx];
            const count = r.byMe ? r.count - 1 : r.count + 1;
            if (count <= 0) reactions.splice(idx, 1);
            else reactions[idx] = { ...r, count, byMe: !r.byMe };
          }
          return { ...m, reactions };
        });
        return { messages: { ...st.messages, [cid]: list } };
      });
    },

    resetSession: () => {
      const st = get();
      stopStream(st.camStream);
      stopScreenShare();
      stopMic();
      window.clearTimeout(toastTimer);
      set({
        ...useStore.getInitialState(),
        knownAccounts: st.knownAccounts,
        voiceChannels: st.voiceChannels,
        voiceUsers: emptyVoiceUsers(st.voiceChannels),
      });
    },

    toggleMic: () => {
      if (get().flags.me?.serverMuted || get().flags.me?.serverDeafened) {
        get().showToast("Um administrador silenciou você.");
        return;
      }
      set((st) => ({ micMuted: !st.micMuted }));
      applyMic();
      publishSpeaking(get().micLevel);
    },

    toggleDeafen: () => {
      if (get().flags.me?.serverDeafened) {
        get().showToast("Um administrador ensurdeceu você.");
        return;
      }
      set((st) => {
        const deafened = !st.deafened;
        return { deafened, micMuted: deafened ? true : st.micMuted };
      });
      applyMic();
      publishSpeaking(get().micLevel);
    },

    toggleCam: async () => {
      const st = get();
      if (st.camOn) {
        stopStream(st.camStream);
        set({ camOn: false, camStream: null });
        return;
      }
      if (!st.connectedVoiceId) {
        get().showToast("Entre em uma call para ligar a câmera.");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 360 },
        });
        set({ camOn: true, camStream: stream });
      } catch {
        get().showToast("Não foi possível acessar a câmera. Verifique as permissões.");
      }
    },

    toggleScreen: async () => {
      const st = get();
      if (st.screenStarting) return;
      if (st.screenStream) {
        stopScreenShare();
        set({ screenOn: false, screenStream: null });
        return;
      }
      if (!st.connectedVoiceId) {
        get().showToast("Entre em uma call para compartilhar a tela.");
        return;
      }
      const devices = navigator.mediaDevices;
      if (!devices?.getDisplayMedia) {
        get().showToast("Este navegador não oferece captura de tela. Use um navegador compatível em HTTPS.");
        return;
      }
      const request = ++screenRequest;
      const profile = screenShareProfile(useSettings.getState());
      set({ screenStarting: true });
      try {
        const stream = await devices.getDisplayMedia({ video: screenCaptureConstraints(profile), audio: false });
        const track = stream.getVideoTracks()[0];
        if (request !== screenRequest || !track || track.readyState !== "live") {
          stopStream(stream);
          return;
        }
        if ("contentHint" in track) track.contentHint = profile.fps === 60 ? "motion" : "detail";
        track.addEventListener("ended", () => {
          if (get().screenStream === stream) {
            stopScreenShare();
            set({ screenOn: false, screenStream: null });
          }
        }, { once: true });
        set({ screenOn: true, screenStream: stream, screenStarting: false });
        const latest = screenShareProfile(useSettings.getState());
        if (latest.height !== profile.height || latest.fps !== profile.fps) updateActiveScreenShare();
      } catch {
        if (request === screenRequest) get().showToast("Compartilhamento de tela cancelado ou indisponível.");
      } finally {
        if (request === screenRequest && get().screenStarting) set({ screenStarting: false });
      }
    },

    toggleScreenView: (ownerId) => set((s) => ({
      hiddenScreenViews: s.hiddenScreenViews.includes(ownerId)
        ? s.hiddenScreenViews.filter((id) => id !== ownerId)
        : [...s.hiddenScreenViews, ownerId],
    })),

    setScreenSharePreferences: (patch) => {
      useSettings.getState().update(patch);
      updateActiveScreenShare();
    },

    startPreview: () => {
      set({ previewing: true });
      void acquireMic();
    },

    stopPreview: () => {
      set({ previewing: false });
      if (!get().connectedVoiceId) {
        stopMic();
        set({ micStream: null, micLevel: 0 });
      }
    },

    restartMic: async () => {
      const st = get();
      if (!st.micStream && !st.previewing && !st.connectedVoiceId) return;
      stopMic();
      set({ micStream: null, micLevel: 0 });
      await acquireMic();
    },

    applyLive: () => updateLive(optsFromSettings()),

    showToast: (msg) => {
      set({ toast: msg });
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => set({ toast: null }), 2600);
    },

    openContextMenu: (id, x, y) => set({ contextMenu: { id, x, y } }),
    closeContextMenu: () => set({ contextMenu: null }),

    setServerMute: (id, on) => {
      if (!isAdmin() || id === "me") return;
      if (isOnline()) {
        emitAdmin("mute", { uid: id, on });
        return;
      }
      set((st) => ({ flags: { ...st.flags, [id]: { ...st.flags[id], serverMuted: on } } }));
      if (id === "me") applyMic();
    },

    setServerDeafen: (id, on) => {
      if (!isAdmin() || id === "me") return;
      if (isOnline()) {
        emitAdmin("deafen", { uid: id, on });
        return;
      }
      set((st) => ({ flags: { ...st.flags, [id]: { ...st.flags[id], serverDeafened: on } } }));
      if (id === "me") applyMic();
    },

    moveToVoice: (id, channelId) => {
      if (!isAdmin() || !get().voiceChannels.some((c) => c.id === channelId)) return;
      if (id === "me") {
        get().joinVoice(channelId);
        return;
      }
      if (isOnline()) {
        emitAdmin("move", { uid: id, channelId });
        return;
      }
      set((st) => ({ voiceUsers: placeUser(st.voiceUsers, id, channelId) }));
    },

    disconnectFromVoice: (id) => {
      if (!isAdmin()) return;
      if (id === "me") {
        get().leaveVoice();
        return;
      }
      if (isOnline()) {
        emitAdmin("disconnect", { uid: id });
        return;
      }
      set((st) => ({ voiceUsers: placeUser(st.voiceUsers, id, null) }));
    },

    kickMember: (id) => {
      if (!isAdmin() || id === "me") return;
      if (isOnline()) {
        emitAdmin("kick", { uid: id });
        return;
      }
      set((st) => {
        const flags = { ...st.flags };
        delete flags[id];
        return {
          members: st.members.filter((m) => m.id !== id),
          voiceUsers: placeUser(st.voiceUsers, id, null),
          flags,
          contextMenu: null,
        };
      });
    },
  };
});
