import type { Socket } from "socket.io-client";
import type { Member } from "./types";
import {
  connectSocket,
  disconnectSocket,
  emitDmList,
  emitUsersList,
  emitVoiceJoin,
  fetchDirectoryUsers,
  isOnline,
  useNet,
  type ServerDirectoryUser,
} from "./net";
import { useStore, type IncomingCall, type ServerMessage, type ServerPresence } from "./store";
import { useAuth } from "./auth";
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
export function bootstrapRealtime(profile: Member, adminPassword?: string, token?: string) {
  clear();
  teardownRtc();

  const unsubNet = useNet.subscribe((s) =>
    useStore.getState().setServerOnline(s.status === "online")
  );
  cleanups.push(unsubNet);

  // No session (profile created before passwords, or expired): ask for the password again.
  const unsubAuth = useNet.subscribe((s) => {
    if (s.error === "AUTH_REQUIRED" && !adminPassword) {
      useStore.getState().resetSession();
      useAuth.getState().logout("Entre com sua senha para proteger e acessar seu perfil.");
    }
  });
  cleanups.push(unsubAuth);

  const socket = connectSocket(
    { name: profile.name, avatar: profile.avatar ?? null, color: profile.color },
    adminPassword,
    token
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
    refreshDmList();
    refreshKnownAccounts();
  });

  socket.on("users:directory", ({ users }: { users?: ServerDirectoryUser[] }) => {
    if (!Array.isArray(users)) return;
    const meUid = useStore.getState().serverUid;
    useStore.getState().rememberAccounts(
      users
        .filter((u) => u.id && u.id !== meUid)
        .map((u) => ({ id: u.id, name: u.name, color: u.color, avatar: u.avatar ?? null }))
    );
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

  socket.on("voice:channels", ({ channels }: { channels: Array<{ id: string; name: string; password?: string }> }) => {
    if (!Array.isArray(channels)) return;
    useStore.getState().applyServerChannels(channels);
    const st = useStore.getState();
    // If the public call we were in vanished, leave it cleanly (private calls are not listed).
    if (
      st.connectedVoiceId &&
      !st.connectedVoiceId.startsWith("priv:") &&
      !channels.some((c) => c.id === st.connectedVoiceId)
    ) {
      st.leaveVoice();
      st.showToast("A call ficou vazia e foi encerrada.");
    }
  });

  socket.on("chat:history", ({ channel, messages }: { channel?: string; messages: ServerMessage[] }) => {
    useStore.getState().applyHistory(messages ?? [], channel ?? "geral");
  });

  socket.on("chat:message", (message: ServerMessage) => {
    useStore.getState().applyChat(message);
  });

  socket.on("chat:reactions", ({ id, reactions }: { id: string; reactions: Record<string, string[]> }) => {
    useStore.getState().applyServerReactions(id, reactions ?? {});
  });

  socket.on("chat:deleted", ({ id, channel }: { id: string; channel: string }) => {
    useStore.getState().applyServerDeletion({ id, channel: channel ?? "geral" });
  });

  /* ---------------------------- private calls ---------------------------- */
  socket.on("call:incoming", (call: IncomingCall) => {
    const st = useStore.getState();
    // Already talking to this person (both pressed "ligar" at the same time): just join.
    if (st.outgoingCall?.channel === call.channel || st.connectedVoiceId === call.channel) return;
    st.setIncomingCall(call);
  });

  socket.on("call:cancelled", ({ channel }: { channel: string }) => {
    const st = useStore.getState();
    if (st.incomingCall?.channel === channel) {
      st.showToast(`Chamada perdida de ${st.incomingCall.name}`);
      st.setIncomingCall(null);
    }
  });

  socket.on("call:accepted", ({ channel }: { channel: string }) => {
    useStore.getState().markCallAccepted(channel);
  });

  socket.on("call:declined", ({ channel, name }: { channel: string; name: string }) => {
    useStore.getState().endPrivateCall(channel, `${name} recusou a chamada`);
  });

  socket.on("call:missed", ({ channel, name }: { channel: string; name: string }) => {
    useStore.getState().endPrivateCall(channel, `${name} não atendeu`);
  });

  socket.on("call:ended", ({ channel, by }: { channel: string; by?: string }) => {
    useStore.getState().endPrivateCall(channel, by ? `${by} encerrou a chamada` : "Chamada encerrada");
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

  // Password changed on another device or account removed: end this session.
  socket.on("auth:revoked", ({ reason }: { reason?: string }) => {
    useStore.getState().resetSession();
    useAuth.getState().logout(reason || "Sua sessão foi encerrada. Entre de novo.");
  });

  socket.on("admin:kicked", ({ reason }: { reason?: string }) => {
    useStore.getState().leaveVoice();
    teardownRtc();
    useStore.getState().showToast(reason || "Você foi expulso da sala por um administrador.");
  });

  const unsubStatus = useNet.subscribe((s) => {
    if (s.status !== "online") {
      teardownRtc();
      // A ringing call cannot be answered without the server.
      const st = useStore.getState();
      if (st.incomingCall) st.setIncomingCall(null);
      if (st.outgoingCall && !st.outgoingCall.accepted) {
        st.endPrivateCall(st.outgoingCall.channel, "A conexão caiu antes de a chamada ser atendida.");
      }
    }
  });
  cleanups.push(unsubStatus);

  return clear;
}

/** Loads all registered/logged-in accounts from the server into knownAccounts. */
export function refreshKnownAccounts() {
  if (!isOnline()) return;
  const storeList = (users: ServerDirectoryUser[]) => {
    const meUid = useStore.getState().serverUid;
    useStore.getState().rememberAccounts(
      users
        .filter((u) => u.id && u.id !== meUid)
        .map((u) => ({ id: u.id, name: u.name, color: u.color, avatar: u.avatar ?? null }))
    );
  };

  emitUsersList((res) => {
    if (res?.ok && Array.isArray(res.users)) {
      storeList(res.users);
      return;
    }
    const auth = useAuth.getState();
    const token = auth.users.find((u) => u.id === auth.sessionUserId)?.token;
    void fetchDirectoryUsers(token).then((users) => {
      if (users.length) storeList(users);
    });
  });
}

/** Loads the DM inbox (conversations + unread counts) from the server, or hydrates local DMs. */
export function refreshDmList() {
  if (!isOnline()) {
    useStore.getState().hydrateLocalDms();
    return;
  }
  const st = useStore.getState();
  emitDmList(st.dmLastRead(), (res) => {
    if (res?.ok && Array.isArray(res.conversations)) {
      useStore.getState().applyDmList(res.conversations);
    }
    if (res?.ok && Array.isArray(res.users)) {
      const meUid = useStore.getState().serverUid;
      useStore.getState().rememberAccounts(
        res.users
          .filter((u) => u.id && u.id !== meUid)
          .map((u) => ({ id: u.id, name: u.name, color: u.color, avatar: u.avatar ?? null }))
      );
    }
  });
  refreshKnownAccounts();
}

export function disconnectRealtime() {
  clear();
  teardownRtc();
  disconnectSocket();
}

export function currentSocket() {
  return socketRef;
}
