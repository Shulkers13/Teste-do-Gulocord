import type { Socket } from "socket.io-client";
import type { Member } from "./types";
import { connectSocket, disconnectSocket, emitVoiceJoin, useNet } from "./net";
import { useStore, type ServerMessage, type ServerPresence } from "./store";
import {
  bindRtcSocket,
  connectToPeers,
  dropPeersExcept,
  initRtc,
  setLocalProvider,
  syncLocalTracks,
  teardownRtc,
} from "./rtc";

let socketRef: Socket | null = null;
let cleanups: Array<() => void> = [];

function clear() {
  for (const fn of cleanups) fn();
  cleanups = [];
  socketRef = null;
  disconnectSocket();
  useStore.getState().setServerOnline(false);
}

/**
 * Connects to the configured Node/Socket.IO server and mirrors room state into
 * the local store. Called from the workspace whenever the profile or URL changes.
 */
export function bootstrapRealtime(profile: Member, adminPassword?: string) {
  clear();
  teardownRtc();

  const unsubNet = useNet.subscribe((s) =>
    useStore.getState().setServerOnline(s.status === "online")
  );
  cleanups.push(unsubNet);

  const socket = connectSocket(
    { name: profile.name, avatar: profile.avatar ?? null, color: profile.color },
    adminPassword
  );
  if (!socket) {
    useStore.getState().setServerOnline(false);
    return clear;
  }
  socketRef = socket;

  setLocalProvider(() => {
    const s = useStore.getState();
    return { mic: s.micStream, cam: s.camStream, screen: s.screenStream };
  });

  let lastStreams = { mic: null as MediaStream | null, cam: null as MediaStream | null, screen: null as MediaStream | null };
  const unsubStore = useStore.subscribe((s) => {
    if (s.micStream !== lastStreams.mic || s.camStream !== lastStreams.cam || s.screenStream !== lastStreams.screen) {
      lastStreams = { mic: s.micStream, cam: s.camStream, screen: s.screenStream };
      syncLocalTracks();
    }
  });
  cleanups.push(unsubStore);

  socket.on("ready", async ({ uid }: { uid: string }) => {
    useStore.getState().setServerIdentity(uid);
    await initRtc(uid);
    bindRtcSocket();
    // Socket.IO may reconnect after sleep (Render) — restore the call automatically.
    const st = useStore.getState();
    if (st.connectedVoiceId) emitVoiceJoin(st.connectedVoiceId);
  });

  socket.on("presence", (list: ServerPresence[]) => {
    useStore.getState().applyPresence(list);
    const st = useStore.getState();
    const mine = list.find((p) => p.uid === st.serverUid);
    const peers = mine?.voice
      ? list.filter((p) => p.voice === mine.voice && p.uid !== mine.uid).map((p) => p.uid)
      : [];
    dropPeersExcept(peers);
  });

  socket.on("voice:peers", ({ peers }: { peers: string[] }) => {
    connectToPeers(peers ?? []);
  });

  socket.on("chat:history", ({ messages }: { messages: ServerMessage[] }) => {
    useStore.getState().applyHistory(messages ?? []);
  });

  socket.on("chat:message", (message: ServerMessage) => {
    useStore.getState().applyChat(message);
  });

  socket.on("chat:reactions", ({ id, reactions }: { id: string; reactions: Record<string, string[]> }) => {
    useStore.getState().applyServerReactions(id, reactions ?? {});
  });

  socket.on("admin:notice", (notice: { kind: string; on?: boolean; channelId?: string }) => {
    const st = useStore.getState();
    if (notice.kind === "mute") {
      st.showToast(notice.on ? "Um administrador silenciou você." : "Seu microfone foi liberado.");
    } else if (notice.kind === "deafen") {
      st.showToast(notice.on ? "Um administrador ensurdeceu você." : "Você voltou a ouvir a call.");
    } else if (notice.kind === "disconnect") {
      st.leaveVoice();
      st.showToast("Um administrador desconectou você da call.");
    } else if (notice.kind === "move" && notice.channelId) {
      st.joinVoice(notice.channelId);
      st.showToast("Um administrador moveu você de canal.");
    }
  });

  socket.on("admin:kicked", ({ reason }: { reason?: string }) => {
    useStore.getState().leaveVoice();
    teardownRtc();
    useStore.getState().showToast(reason || "Você foi expulso da sala por um administrador.");
  });

  const unsubStatus = useNet.subscribe((s) => {
    if (s.status !== "online") teardownRtc();
  });
  cleanups.push(unsubStatus);

  return clear;
}

export function disconnectRealtime() {
  clear();
  teardownRtc();
  disconnectSocket();
}

export function currentSocket() {
  return socketRef;
}
