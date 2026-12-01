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
export async function autodetectServer() {
  if (getServerUrl()) return;
  if (!/^https?:$/.test(window.location.protocol)) return;
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${window.location.origin}/api/health`, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) return;
    const data = (await res.json()) as { ok?: boolean };
    if (data?.ok) {
      useNet.setState((s) => ({ url: window.location.origin, epoch: s.epoch + 1 }));
    }
  } catch {
    // Sem backend na mesma origem: segue em modo local.
  }
}

export function connectSocket(
  profile: { name: string; avatar?: string | null; color: string },
  adminPassword?: string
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
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
    auth: { name: profile.name, avatar: profile.avatar ?? null, color: profile.color, adminPassword },
  });
  socket.on("ready", ({ uid, admin }) => {
    useNet.setState({ status: "online", uid, admin: !!admin, error: null });
  });
  socket.on("connect_error", (err) => {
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
export function emitChat(content: string, attachment: unknown, clientId: string) {
  socket?.emit("chat:send", { content, attachment, clientId });
}

export function emitReaction(id: string, emoji: string) {
  socket?.emit("chat:react", { id, emoji });
}

export function emitVoiceJoin(channelId: string) {
  socket?.emit("voice:join", channelId);
}

export function emitVoiceLeave() {
  socket?.emit("voice:leave");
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
  return api<{ ok: boolean; persistent: boolean; connections: number; turnConfigured: boolean }>("/api/health");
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

export async function fetchServerUsers(adminPassword: string) {
  return api<{ users: { id: string; name: string; avatar: string | null; color: string; created_at: string; is_admin: boolean }[] }>(
    "/api/admin/users",
    { adminPassword }
  );
}

export async function deleteServerUser(id: string, adminPassword: string) {
  await api(`/api/admin/users/${id}`, { method: "DELETE", adminPassword });
}
