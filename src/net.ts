import { io, type Socket } from "socket.io-client";
import { create } from "zustand";

const URL_KEY = "gulocord-server-url";
const DEFAULT_URL = (import.meta.env.VITE_SERVER_URL as string | undefined)?.trim() ?? "";

export type NetStatus = "local" | "connecting" | "online" | "error";

interface NetState {
  url: string;
  /** Increments whenever the user explicitly reconnects. */
  epoch: number;
  status: NetStatus;
  error: string | null;
  uid: string | null;
  admin: boolean;
  set: (patch: Partial<Omit<NetState, "set">>) => void;
}

export const useNet = create<NetState>((set) => ({
  url: (localStorage.getItem(URL_KEY) ?? DEFAULT_URL).replace(/\/+$/, ""),
  epoch: 0,
  status: "local",
  error: null,
  uid: null,
  admin: false,
  set: (patch) => set(patch),
}));

let socket: Socket | null = null;

export function isOnline() {
  return useNet.getState().status === "online" && !!socket?.connected;
}

export function getSocket() {
  return socket;
}

export function getServerUrl() {
  return useNet.getState().url;
}

export function setServerUrl(url: string) {
  const clean = url.trim().replace(/\/+$/, "");
  localStorage.setItem(URL_KEY, clean);
  useNet.setState({ url: clean });
}

/**
 * When the site itself is served by the Node backend (single Render service),
 * there is no need to configure VITE_SERVER_URL: detect /api/health on the
 * same origin and use it automatically.
 */
let detecting: Promise<boolean> | null = null;

export function autodetectServer(): Promise<boolean> {
  if (getServerUrl()) return Promise.resolve(true);
  if (!/^https?:$/.test(window.location.protocol)) return Promise.resolve(false);
  detecting ??= (async () => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 2500);
      const res = await fetch(`${window.location.origin}/api/health`, { signal: controller.signal });
      window.clearTimeout(timer);
      if (!res.ok) return false;
      const data = (await res.json()) as { ok?: boolean };
      if (data?.ok) {
        useNet.setState((s) => ({ url: window.location.origin, epoch: s.epoch + 1 }));
        return true;
      }
    } catch {
      // Sem backend na mesma origem: segue em modo local.
    }
    return false;
  })().finally(() => {
    detecting = null;
  });
  return detecting;
}

/* ------------------------------ account auth ------------------------------ */
export interface ServerProfile {
  id: string;
  name: string;
  color: string;
  avatar: string | null;
}

async function authFetch<T>(path: string, body: unknown, token?: string, timeoutMs = 45_000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getServerUrl()}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body ?? {}),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
    return data as T;
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      throw new Error("O servidor não respondeu. Se ele estava dormindo, tente de novo em alguns segundos.");
    }
    if (err instanceof TypeError) throw new Error("Não foi possível falar com o servidor.");
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export function loginServer(name: string, password: string, avatar?: string | null) {
  return authFetch<{ ok: true; token: string; user: ServerProfile; created: boolean; claimed: boolean }>(
    "/api/auth/login",
    { name, password, ...(avatar !== undefined ? { avatar } : {}) }
  );
}

export function changePasswordServer(token: string, current: string, next: string) {
  return authFetch<{ ok: true }>("/api/auth/password", { current, next }, token, 20_000);
}

export function logoutServer(token: string) {
  void authFetch("/api/auth/logout", {}, token, 8000).catch(() => {});
}

export function emitProfileUpdate(avatar: string | null) {
  return new Promise<{ ok?: boolean; error?: string }>((resolve) => {
    if (!socket?.connected) return resolve({ error: "offline" });
    socket.timeout(10_000).emit("profile:update", { avatar }, (err: Error | null, res: { ok?: boolean; error?: string }) =>
      resolve(err ? { error: "timeout" } : res)
    );
  });
}

export function connectSocket(
  profile: { name: string; avatar?: string | null; color: string },
  adminPassword?: string,
  token?: string
) {
  disconnectSocket();
  const url = getServerUrl();
  if (!url) {
    useNet.setState({ status: "local", error: null });
    return null;
  }
  useNet.setState({ status: "connecting", error: null });
  socket = io(url, {
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
    auth: { token, avatar: profile.avatar ?? null, adminPassword },
  });
  socket.on("ready", ({ uid, admin }) => {
    useNet.setState({ status: "online", uid, admin: !!admin, error: null });
  });
  socket.on("connect_error", (err) => {
    if (err.message === "AUTH_REQUIRED") {
      // Session missing/expired: stop retrying, the app sends the user to the login screen.
      socket?.disconnect();
      useNet.setState({ status: "error", error: "AUTH_REQUIRED" });
      return;
    }
    useNet.setState({ status: "error", error: err.message || "Falha ao conectar ao servidor." });
  });
  socket.on("disconnect", () => {
    useNet.setState({ status: socket?.active ? "connecting" : "error", uid: null });
  });
  socket.on("connect", () => {
    useNet.setState((s) => ({ status: s.uid ? "online" : "connecting", error: null }));
  });
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
  useNet.setState({ status: "local", uid: null, admin: false, error: null });
}

/* ------------------------------- emitters -------------------------------- */
export function emitChat(content: string, attachment: unknown, clientId: string, channel = "geral") {
  socket?.emit("chat:send", { content, attachment, clientId, channel });
}

export function emitOpenChannel(channel: string) {
  socket?.emit("chat:open", { channel });
}

export function emitReaction(id: string, emoji: string) {
  socket?.emit("chat:react", { id, emoji });
}

export function emitDeleteMessage(
  id: string,
  channel: string,
  ack: (res: { ok?: boolean; error?: string }) => void
) {
  if (!socket) return ack({ error: "Sem conexão com o servidor." });
  socket
    .timeout(8000)
    .emit(
      "chat:delete",
      { id, channel },
      (err: Error | null, res: { ok?: boolean; error?: string }) => {
        ack(err ? { error: "O servidor não respondeu. Tente de novo." } : res);
      }
    );
}

export function emitVoiceJoin(channelId: string) {
  socket?.emit("voice:join", channelId);
}

export function emitVoiceLeave() {
  socket?.emit("voice:leave");
}

export function emitSpeaking(speaking: boolean) {
  socket?.emit("voice:speaking", { speaking });
}

export function emitCallStart(
  to: string,
  video: boolean,
  ack: (res: { ok?: boolean; error?: string; channel?: string }) => void
) {
  if (!socket) return ack({ error: "Sem conexão com o servidor." });
  socket.timeout(8000).emit("call:start", { to, video }, (err: Error | null, res: { ok?: boolean; error?: string; channel?: string }) => {
    ack(err ? { error: "O servidor não respondeu. Tente de novo." } : res);
  });
}

export function emitCallDecline(channel: string) {
  socket?.emit("call:decline", { channel });
}

export interface ServerDmSummary {
  channel: string;
  peerId: string;
  peerName: string;
  peerColor: string;
  peerAvatar: string | null;
  lastText: string;
  lastTs: number;
  lastFromMe: boolean;
  unread: number;
  online?: boolean;
}

export interface ServerDirectoryUser {
  id: string;
  name: string;
  color: string;
  avatar: string | null;
}

export function emitDmList(
  lastRead: Record<string, number>,
  ack: (res: { ok?: boolean; error?: string; conversations?: ServerDmSummary[]; users?: ServerDirectoryUser[] }) => void
) {
  if (!socket) return;
  socket.timeout(8000).emit("dm:list", { lastRead }, (err: Error | null, res: { ok?: boolean; conversations?: ServerDmSummary[]; users?: ServerDirectoryUser[] }) => {
    ack(err ? { error: "timeout" } : res);
  });
}

export function emitUsersList(
  ack: (res: { ok?: boolean; error?: string; users?: ServerDirectoryUser[] }) => void
) {
  if (!socket) return;
  socket.timeout(6000).emit("users:list", {}, (err: Error | null, res: { ok?: boolean; users?: ServerDirectoryUser[] }) => {
    ack(err ? { error: "timeout" } : res);
  });
}

export function emitCreateVoice(
  name: string,
  password: string,
  ack: (res: { ok?: boolean; error?: string; channel?: { id: string; name: string } }) => void
) {
  socket?.emit("voice:create", { name, password }, ack);
}

export function emitDeleteVoice(id: string) {
  socket?.emit("voice:delete", { id }, () => {});
}

export function emitSignal(to: string, data: unknown) {
  socket?.emit("rtc:signal", { to, data });
}

export function emitMedia(to: string, media: { cam: boolean; screen: boolean }) {
  socket?.emit("rtc:media", { to, media });
}

export function emitAdmin(event: "mute" | "deafen" | "move" | "disconnect" | "kick", payload: object) {
  socket?.emit(`admin:${event}`, payload, () => {});
}

/* --------------------------------- REST ---------------------------------- */
async function api<T>(path: string, init?: RequestInit & { adminPassword?: string }): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (init?.adminPassword) headers["x-admin-password"] = init.adminPassword;
  const res = await fetch(`${getServerUrl()}${path}`, { ...init, headers: { ...headers, ...(init?.headers as object) } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

export async function fetchHealth() {
  return api<{ ok: boolean; persistent: boolean; connections: number; dynamicCalls?: number; turnConfigured: boolean }>("/api/health");
}

export async function fetchIceServers(): Promise<RTCIceServer[]> {
  try {
    const data = await api<{ iceServers: RTCIceServer[] }>("/api/turn");
    const list = data.iceServers?.length ? data.iceServers : [];
    if (!list.some((s) => JSON.stringify(s.urls).includes("stun:"))) {
      list.unshift({ urls: "stun:stun.l.google.com:19302" });
    }
    return list;
  } catch {
    return [{ urls: "stun:stun.l.google.com:19302" }];
  }
}

export async function fetchDirectoryUsers(token?: string): Promise<ServerDirectoryUser[]> {
  if (!getServerUrl()) return [];
  try {
    const data = await api<{ users?: ServerDirectoryUser[] }>("/api/users", {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    return Array.isArray(data.users) ? data.users : [];
  } catch {
    return [];
  }
}

export async function fetchServerUsers(adminPassword: string) {
  return api<{ users: { id: string; name: string; avatar: string | null; color: string; created_at: string; is_admin: boolean }[] }>(
    "/api/admin/users",
    { adminPassword }
  );
}

export async function deleteServerUser(id: string, adminPassword: string) {
  await api(`/api/admin/users/${id}`, { method: "DELETE", adminPassword });
}
