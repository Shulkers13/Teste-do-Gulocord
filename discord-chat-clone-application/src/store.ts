import { create } from "zustand";
import type {
  Attachment,
  Member,
  Message,
  VoiceChannel,
  VoiceFlags,
} from "./types";
import { ME, TEXT_CHANNELS } from "./data";
import { startMic, stopMic, updateLive, type MicOptions } from "./audio";
import { useSettings } from "./settings";
import { playSound } from "./sounds";
import { api } from "./api";

export type View = "chat" | "call";

export interface ContextMenuState {
  id: string;
  x: number;
  y: number;
}

interface Store {
  ready: boolean;
  me: Member | null;
  admin: boolean;
  members: Member[]; // online users
  textChannels: { id: string; name: string; type: "text"; topic?: string }[];
  voiceChannels: VoiceChannel[];
  messages: Record<string, Message[]>;
  voiceUsers: Record<string, string[]>;
  flags: Record<string, VoiceFlags>;
  iceservers: RTCIceServer[];

  view: View;
  activeTextId: string;
  connectedVoiceId: string | null;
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

  applyHello: (h: any) => void;
  onRtc: (fn: (m: any) => void) => () => void;

  setView: (view: View) => void;
  setDrawer: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  openText: (id: string) => void;
  requestVoice: (id: string) => void;
  joinVoice: (id: string) => void;
  leaveVoice: () => void;
  submitPassword: (id: string, password: string) => void;
  closePasswordPrompt: () => void;
  createVoice: (name: string, password: string) => void;
  addVoiceChannel: (name: string, password: string) => Promise<string | null>;
  removeVoiceChannel: (id: string) => void;
  sendMessage: (content: string, attachment?: Attachment) => void;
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
  const norm = (id: string) => (id && id === get().me?.id ? "me" : id);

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
      if (!stream) return;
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

  /* ------------------------- server event wiring ------------------------- */
  let wired = false;
  const wire = () => {
    if (wired) return;
    wired = true;
    api.on("msg", (m) => {
      const msg = m.message;
      msg.authorId = norm(msg.authorId);
      if (msg.authorId !== "me") playSound("message");
      set((st) => {
        const cid = msg.channel ?? st.activeTextId;
        const list = st.messages[cid] ?? [];
        if (list.some((m) => m.id === msg.id)) return st; // dedupe (reconnect/replay)
        return { messages: { ...st.messages, [cid]: [...list, msg] } };
      });
    });
    api.on("react", (m) => {
      set((st) => {
        const out: Record<string, Message[]> = {};
        for (const [cid, list] of Object.entries(st.messages)) {
          out[cid] = list.map((msg) =>
            msg.id === m.messageId
              ? {
                  ...msg,
                  reactions: (m.reactions as any[]).map((r) => ({
                    emoji: r.emoji,
                    count: r.count,
                    byMe: (r.users ?? []).includes(st.me?.id),
                  })),
                }
              : msg
          );
        }
        return { messages: out };
      });
    });
    api.on("voice", (m) => {
      const voiceUsers: Record<string, string[]> = {};
      for (const [cid, ids] of Object.entries(m.voice as Record<string, string[]>))
        voiceUsers[cid] = ids.map(norm);
      set({ voiceUsers });
    });
    api.on("online", (m) => {
      const members: Member[] = (m.users as any[]).map((u) => ({
        id: norm(u.id),
        name: u.name,
        color: u.color,
        avatar: u.avatar ?? null,
        status: "online" as const,
        isBot: u.isAdmin ? true : undefined,
      }));
      set({ members });
    });
    api.on("channels", (m) => {
      const channels = (m.channels as any[]).filter((c) => c.type === "voice");
      set({ voiceChannels: channels });
    });
    api.on("flags", (m) => {
      const flags: Record<string, VoiceFlags> = {};
      for (const [uid, f] of Object.entries(m.flags as Record<string, any>))
        flags[norm(uid)] = f;
      set({ flags });
      applyMic();
    });
    api.on("me", (m) => {
      const u = m.user;
      set({ me: { id: "me", name: u.name, color: u.color, avatar: u.avatar ?? null, status: "online" } });
    });
    api.on("kicked", () => {
      get().resetSession();
      window.location.reload();
    });
    api.on("_close", () => {
      if (get().ready) get().showToast("Conexão perdida. Tentando reconectar…");
    });
  };

  return {
    ready: false,
    me: null,
    admin: false,
    members: [],
    textChannels: TEXT_CHANNELS,
    voiceChannels: [],
    messages: {},
    voiceUsers: {},
    flags: {},
    iceservers: [{ urls: "stun:stun.l.google.com:19302" }],

    view: "chat",
    activeTextId: "geral",
    connectedVoiceId: null,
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

    applyHello: (h) => {
      wire();
      const channels = (h.channels as any[]) ?? [];
      const voiceChannels = channels.filter((c) => c.type === "voice");
      const firstText = channels.find((c) => c.type === "text")?.id ?? "geral";
      const voiceUsers: Record<string, string[]> = {};
      for (const [cid, ids] of Object.entries(h.voice as Record<string, string[]>))
        voiceUsers[cid] = (ids as string[]).map(norm);
      const flags: Record<string, VoiceFlags> = {};
      for (const [uid, f] of Object.entries(h.flags as Record<string, any>))
        flags[norm(uid)] = f as VoiceFlags;
      const messages: Record<string, Message[]> = {};
      for (const [cid, list] of Object.entries(h.messages as Record<string, Message[]>)) {
        messages[cid] = (list as any[]).map((m) => ({
          ...m,
          authorId: norm(m.authorId),
          reactions: (m.reactions ?? []).map((r: any) => ({
            emoji: r.emoji,
            count: r.count,
            byMe: (r.users ?? []).includes(h.user.id),
          })),
        }));
      }
      set({
        ready: true,
        admin: !!h.admin,
        me: { id: "me", name: h.user.name, color: h.user.color, avatar: h.user.avatar ?? null, status: "online" },
        members: (h.online ?? []).map((u: any) => ({
          id: norm(u.id),
          name: u.name,
          color: u.color,
          avatar: u.avatar ?? null,
          status: "online" as const,
        })),
        voiceChannels,
        messages,
        voiceUsers,
        flags,
        iceservers: h.iceservers ?? get().iceservers,
        activeTextId: firstText,
      });
      // If I am in a voice channel per server state, reflect it.
      const myChannel = Object.entries(voiceUsers).find(([, ids]) => ids.includes("me"))?.[0] ?? null;
      if (myChannel) set({ connectedVoiceId: myChannel, view: "call" });
    },

    onRtc: (fn) => api.on("rtc", fn),

    setView: (view) => set({ view }),
    setDrawer: (drawer) => set({ drawer }),
    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

    openText: (id) => set({ activeTextId: id, view: "chat", drawer: false }),

    requestVoice: (id) => {
      if (get().connectedVoiceId === id) {
        set({ view: "call", drawer: false });
        return;
      }
      get().joinVoice(id);
    },

    joinVoice: async (id) => {
      try {
        const r = await api.request({ t: "voice", action: "join", channelId: id });
        set({ connectedVoiceId: r.channelId, view: "call", drawer: false, passwordPromptId: null });
        playSound("join");
        get().showToast(`Você entrou na call`);
        void acquireMic();
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Não foi possível entrar.";
        if (/senha/i.test(msg)) set({ passwordPromptId: id });
        else get().showToast(msg);
      }
    },

    leaveVoice: () => {
      api.send({ t: "voice", action: "leave" });
      const st = get();
      stopStream(st.camStream);
      stopStream(st.screenStream);
      stopMic();
      set({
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
      api.send({ t: "voice", action: "join", channelId: id, password });
      // joinVoice handles errors; here we just optimistically try via request:
      api
        .request({ t: "voice", action: "join", channelId: id, password })
        .then((r) => {
          set({ connectedVoiceId: r.channelId, view: "call", passwordPromptId: null });
          playSound("join");
          void acquireMic();
        })
        .catch(() => get().showToast("Senha incorreta."));
    },

    closePasswordPrompt: () => set({ passwordPromptId: null }),

    createVoice: (name, password) => {
      void get().addVoiceChannel(name, password).then((id) => {
        if (id) void get().joinVoice(id);
      });
    },

    addVoiceChannel: async (name, password) => {
      try {
        const r = await api.request({ t: "chan", action: "add", name, password });
        return r.id ?? null;
      } catch (e) {
        get().showToast(e instanceof Error ? e.message : "Não foi possível criar o canal.");
        return null;
      }
    },

    removeVoiceChannel: (id) => {
      api.send({ t: "chan", action: "del", id });
    },

    sendMessage: (content, attachment) => {
      api.send({ t: "msg", channel: get().activeTextId, content, attachment });
    },

    toggleReaction: (messageId, emoji) => {
      api.send({ t: "react", messageId, emoji });
    },

    resetSession: () => {
      const st = get();
      stopStream(st.camStream);
      stopStream(st.screenStream);
      stopMic();
      window.clearTimeout(toastTimer);
      set({
        ...useStore.getInitialState(),
        iceservers: st.iceservers,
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
      api.send({ t: "admin", action: "mute", userId: get().me?.id && id === "me" ? get().me!.id : id, on });
    },
    setServerDeafen: (id, on) => {
      api.send({ t: "admin", action: "deafen", userId: id === "me" ? get().me!.id : id, on });
    },
    moveToVoice: (id, channelId) => {
      if (id === "me") {
        get().joinVoice(channelId);
        return;
      }
      api.send({ t: "admin", action: "move", userId: id === "me" ? get().me!.id : id, channelId });
    },
    disconnectFromVoice: (id) => {
      if (id === "me") {
        get().leaveVoice();
        return;
      }
      api.send({ t: "admin", action: "move", userId: id, channelId: null });
    },
    kickMember: (id) => {
      api.send({ t: "admin", action: "kick", userId: id });
      set({ contextMenu: null });
    },
  };
});

export { ME };
