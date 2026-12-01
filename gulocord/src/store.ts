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
import { playSound } from "./sounds";
import {
  emitAdmin,
  emitChat,
  emitReaction,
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
  camStream: MediaStream | null;
  screenStream: MediaStream | null;
  micStream: MediaStream | null;
  micLevel: number;
  previewing: boolean;

  toast: string | null;
  contextMenu: ContextMenuState | null;
  serverUid: string | null;
  serverOnline: boolean;

  setServerIdentity: (uid: string | null) => void;
  setServerOnline: (online: boolean) => void;
  applyPresence: (list: ServerPresence[]) => void;
  applyHistory: (list: ServerMessage[]) => void;
  applyChat: (raw: ServerMessage) => void;
  applyServerReactions: (id: string, raw: Record<string, string[]>) => void;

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
  removeVoiceChannel: (id: string) => void;
  sendMessage: (content: string, attachment?: Attachment) => void;
  receive: (channelId: string, authorId: string, content: string) => void;
  toggleReaction: (messageId: string, emoji: string) => void;
  resetSession: () => void;
  toggleMic: () => void;
  toggleDeafen: () => void;
  toggleCam: () => Promise<void>;
  toggleScreen: () => Promise<void>;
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

  const acquireMic = async () => {
    if (get().micStream) return;
    try {
      const stream = await startMic(optsFromSettings(), (lvl) => set({ micLevel: lvl }));
      if (!stream) return; // substituído por outra chamada
      if (!get().previewing && !get().connectedVoiceId) {
        stopMic();
        set({ micLevel: 0 });
        return;
      }
      set({ micStream: stream });
      applyMic();
    } catch {
      set({ micLevel: 0 });
    }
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
    camStream: null,
    screenStream: null,
    micStream: null,
    micLevel: 0,
    previewing: false,

    toast: null,
    contextMenu: null,
    serverUid: null,
    serverOnline: false,

    setServerIdentity: (uid) => set({ serverUid: uid }),
    setServerOnline: (online) => set({ serverOnline: online }),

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
    },

    applyHistory: (list) => {
      const meUid = get().serverUid;
      const mapped: Message[] = list.map((m) => ({
        id: m.id,
        authorId: m.authorId === meUid ? "me" : (m.authorId ?? "sistema"),
        content: m.content,
        ts: m.ts,
        attachment: m.attachment ?? undefined,
        reactions: Object.entries(m.reactions ?? {}).map(([emoji, users]) => ({
          emoji,
          count: users.length,
          byMe: !!meUid && users.includes(meUid),
        })),
      }));
      set((st) => ({ messages: { ...st.messages, geral: mapped } }));
    },

    applyChat: (raw) => {
      const meUid = get().serverUid;
      const authorId = raw.authorId === meUid ? "me" : (raw.authorId ?? "sistema");
      const message: Message = {
        id: raw.id,
        authorId,
        content: raw.content,
        ts: raw.ts,
        attachment: raw.attachment ?? undefined,
        reactions: Object.entries(raw.reactions ?? {}).map(([emoji, users]) => ({
          emoji,
          count: users.length,
          byMe: !!meUid && users.includes(meUid),
        })),
      };
      set((st) => {
        const current = st.messages.geral ?? [];
        const exists = current.some((m) => m.id === message.id);
        const members = st.members.some((m) => m.id === authorId)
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
            geral: exists
              ? current.map((m) => (m.id === message.id ? message : m))
              : [...current, message],
          },
        };
      });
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
      set({
        voiceUsers: placeUser(st.voiceUsers, "me", id),
        connectedVoiceId: id,
        view: "call",
        drawer: false,
        passwordPromptId: null,
      });
      playSound("join");
      get().showToast(`Você entrou em ${ch.name}`);
      if (isOnline()) emitVoiceJoin(id);
      void acquireMic();
    },

    leaveVoice: () => {
      const st = get();
      if (!st.connectedVoiceId) return;
      stopStream(st.camStream);
      stopStream(st.screenStream);
      stopMic();
      if (isOnline()) emitVoiceLeave();
      set({
        voiceUsers: placeUser(st.voiceUsers, "me", null),
        connectedVoiceId: null,
        view: "chat",
        camOn: false,
        screenOn: false,
        camStream: null,
        screenStream: null,
        micStream: null,
        micLevel: 0,
      });
      playSound("leave");
      get().showToast("Você saiu da call");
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
      const id = get().addVoiceChannel(label, password);
      if (id) get().joinVoice(id);
      else get().showToast("Já existe uma call com esse nome.");
    },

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

    sendMessage: (content, attachment) => {
      const channelId = get().activeTextId;
      if (!content && !attachment) return;
      const id = uid();
      const msg: Message = { id, authorId: "me", content, ts: Date.now(), attachment };
      set((st) => ({
        messages: { ...st.messages, [channelId]: [...(st.messages[channelId] ?? []), msg] },
      }));
      if (isOnline() && channelId === "geral") {
        emitChat(content, attachment ?? null, id);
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
      stopStream(st.screenStream);
      stopMic();
      window.clearTimeout(toastTimer);
      set({
        ...useStore.getInitialState(),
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
    },

    toggleCam: async () => {
      const st = get();
      if (st.camOn) {
        stopStream(st.camStream);
        set({ camOn: false, camStream: null });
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
      if (st.screenOn) {
        stopStream(st.screenStream);
        set({ screenOn: false, screenStream: null });
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        stream.getVideoTracks()[0]?.addEventListener("ended", () =>
          set({ screenOn: false, screenStream: null })
        );
        set({ screenOn: true, screenStream: stream });
      } catch {
        get().showToast("Compartilhamento de tela cancelado ou indisponível.");
      }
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
