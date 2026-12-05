import "dotenv/config";
import http from "node:http";
import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import { Server } from "socket.io";
import {
  initDb,
  isPersistent,
  closeDb,
  useMemory,
  upsertUser,
  listUsers,
  deleteUser,
  listMessages,
  listDmConversations,
  insertMessage,
  toggleReaction,
  getMessageById,
  deleteMessageById,
  setUserAvatar,
} from "./db.js";
import { registerAuthRoutes, userFromToken, tokenHashOf } from "./auth.js";

const PORT = Number(process.env.PORT || 8787);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "EU!";
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN?.trim() || "*";
const origins = CLIENT_ORIGIN === "*" ? true : CLIENT_ORIGIN.split(",").map((s) => s.trim());

const app = express();
// Render fica atrás de um proxy: usa o IP real do cliente no limite de tentativas.
app.set("trust proxy", 1);
app.use(cors({ origin: origins }));
app.use(express.json({ limit: "18mb" }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: origins, methods: ["GET", "POST"] },
  maxHttpBufferSize: 18 * 1024 * 1024,
  pingInterval: 20_000,
  pingTimeout: 30_000,
});

const isAdminRequest = (req) =>
  req.get("x-admin-password") === ADMIN_PASSWORD ||
  req.query.adminPassword === ADMIN_PASSWORD;

/* --------------------------------- TURN ---------------------------------- */
async function getIceServers() {
  const iceServers = [{ urls: ["stun:stun.l.google.com:19302", "stun:global.stun.twilio.com:3478"] }];

  // Twilio Network Traversal (credenciais temporárias)
  if (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) {
    try {
      const basic = Buffer.from(
        `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
      ).toString("base64");
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Tokens.json`,
        {
          method: "POST",
          headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
          body: "Ttl=86400",
        }
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.ice_servers) && data.ice_servers.length) return data.ice_servers;
      }
      console.warn("[turn] Twilio respondeu", res.status);
    } catch (err) {
      console.warn("[turn] Falha ao gerar credenciais Twilio:", err.message);
    }
  }

  // TURN estático (coturn, Metered, Xirsys etc.)
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL.split(",").map((s) => s.trim()).filter(Boolean),
      username: process.env.TURN_USERNAME || "gulocord",
      credential: process.env.TURN_CREDENTIAL || "",
    });
  } else {
    console.warn("[turn] TURN_URL ausente: apenas STUN configurado (chamadas podem falhar em redes restritas).");
  }
  return iceServers;
}

/* --------------------------------- REST ---------------------------------- */
app.get("/api", (_req, res) => res.json({ name: "GuloCord API", ok: true }));
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    persistent: isPersistent(),
    connections: io.engine.clientsCount,
    dynamicCalls: dynamicChannels.size,
    turnConfigured: Boolean(
      process.env.TURN_URL ||
      (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN)
    ),
  });
});
app.get("/api/turn", async (_req, res) => res.json({ iceServers: await getIceServers() }));
app.get("/api/messages", async (req, res) => {
  try {
    res.json({ messages: await listMessages(String(req.query.channel || "geral")) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.get("/api/admin/users", async (req, res) => {
  if (!isAdminRequest(req)) return res.status(401).json({ error: "Senha de admin inválida." });
  try {
    res.json({ users: await listUsers() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.delete("/api/admin/users/:id", async (req, res) => {
  if (!isAdminRequest(req)) return res.status(401).json({ error: "Senha de admin inválida." });
  try {
    await deleteUser(req.params.id);
    for (const s of socketsOf(String(req.params.id))) {
      s.emit("auth:revoked", { reason: "Sua conta foi removida por um administrador." });
      s.disconnect(true);
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

registerAuthRoutes(app, {
  // Trocou a senha: derruba as outras sessões abertas (outros aparelhos).
  onPasswordChanged: (userId, keepToken) => {
    const keep = tokenHashOf(keepToken);
    for (const s of socketsOf(String(userId))) {
      if (s.data.tokenHash === keep) continue;
      s.emit("auth:revoked", { reason: "A senha deste perfil foi trocada. Entre de novo." });
      s.disconnect(true);
    }
  },
});
/* ----------------------- frontend no mesmo serviço ----------------------- */
// Se `npm run build` gerou dist/ na raiz, o próprio backend serve o site.
// Assim dá para publicar tudo em UM único Web Service no Render.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distCandidates = [
  path.resolve(__dirname, "../../dist"),
  path.resolve(__dirname, "../dist"),
];
const distDir =
  distCandidates.find((dir) => existsSync(path.join(dir, "index.html"))) ?? distCandidates[0];
if (existsSync(distDir)) {
  app.use(express.static(distDir));
  // SPA: qualquer rota que não seja da API devolve o index.html.
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(distDir, "index.html")));
  console.log("[web] Servindo frontend de", distDir);
} else {
  console.warn("[web] dist/ não encontrado: apenas a API está disponível.");
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Erro interno." });
});

/* ------------------------- voice channels (dynamic) ---------------------- */
// Fixos: nunca somem. Dinâmicos: somem quando o último participante sair.
const BASE_CHANNELS = [
  { id: "voz-1", name: "Voz 1", type: "voice", fixed: true },
  { id: "voz-2", name: "Voz 2", type: "voice", fixed: true },
  { id: "voz-3", name: "Voz 3", type: "voice", fixed: true },
];

/** id -> { id, name, type, password, fixed, creatorUid, createdAt, everOccupied } */
const dynamicChannels = new Map();

const allChannels = () => [...BASE_CHANNELS, ...dynamicChannels.values()];

const publicChannels = () =>
  allChannels().map((c) => ({
    id: c.id,
    name: c.name,
    type: "voice",
    fixed: !!c.fixed,
    password: c.password || undefined,
  }));

const broadcastChannels = () => io.emit("voice:channels", { channels: publicChannels() });

const channelIds = () => new Set(allChannels().map((c) => c.id));

/**
 * Remove dynamic calls with no one inside. A channel created but never joined
 * gets a short grace period so its creator has time to enter.
 */
function pruneChannels() {
  const occupied = new Set(
    presenceList()
      .map((p) => p.voice)
      .filter(Boolean)
  );
  let changed = false;
  for (const [id, ch] of dynamicChannels) {
    if (occupied.has(id)) {
      ch.everOccupied = true;
      continue;
    }
    const graceOver = Date.now() - ch.createdAt > 20_000;
    if (ch.everOccupied || graceOver) {
      dynamicChannels.delete(id);
      changed = true;
      console.log(`[voice] call "${ch.name}" removida (vazia).`);
    }
  }
  if (changed) broadcastChannels();
  return changed;
}

setInterval(pruneChannels, 5000).unref();

/* -------------------------------- presence ------------------------------- */
const sockets = () => [...io.sockets.sockets.values()];

function presenceList() {
  const byUid = new Map();
  for (const s of sockets()) {
    if (!s.data.user) continue;
    const { uid, name, color, avatar, admin, voice, flags } = s.data.profile;
    const current = byUid.get(uid);
    if (!current || (!current.voice && voice)) {
      byUid.set(uid, { uid, name, color, avatar, admin, voice: voice ?? null, ...flags });
    }
  }
  return [...byUid.values()];
}

/** Latest set of online user ids, used to emit join/leave markers only once per person. */
let onlineUids = new Set();

const broadcastPresence = () => {
  const list = presenceList();
  io.emit("presence", list);
  const next = new Set(list.map((p) => p.uid));
  const joined = [...next].filter((uid) => !onlineUids.has(uid));
  const left = [...onlineUids].filter((uid) => !next.has(uid));
  onlineUids = next;
  return { joined, left };
};

const knownNames = new Map();
const nameOf = (uid, fallback = "Alguém") =>
  sockets().find((x) => x.data.profile?.uid === uid)?.data.profile?.name ??
  knownNames.get(uid) ??
  fallback;

/** Persists and broadcasts a centered system line: "Fulano entrou na sala / saiu da sala". */
async function systemMarker(name, action) {
  try {
    const saved = await insertMessage({
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      channel: "geral",
      user: { id: null, name: "Sala", color: "#949ba4", avatar: null },
      content: `${name} ${action}`,
      kind: "system",
    });
    io.emit("chat:message", { ...saved, channel: "geral" });
  } catch (err) {
    console.error("[system] marcador:", err.message);
  }
}

/** Channel key for a private conversation; always the same for both people. */
const dmKey = (a, b) => `dm:${[a, b].sort().join(":")}`;

/** Only the two participants may read/send in a DM channel. */
function dmPeerFromChannel(channel, uid) {
  if (typeof channel !== "string" || !channel.startsWith("dm:")) return null;
  const parts = channel.slice(3).split(":");
  if (parts.length !== 2 || !parts.includes(uid)) return null;
  return parts.find((p) => p !== uid) ?? null;
}

function emitToUsers(channel, uid, event, payload) {
  const peer = dmPeerFromChannel(channel, uid);
  if (!peer) return false;
  const targets = new Set([uid, peer]);
  for (const s of sockets()) {
    if (targets.has(s.data.profile?.uid)) s.emit(event, payload);
  }
  return true;
}

const peersInVoice = (channelId, exceptUid) =>
  presenceList()
    .filter((p) => p.voice === channelId && p.uid !== exceptUid)
    .map((p) => p.uid);

function socketsOf(uid) {
  return sockets().filter((s) => s.data.profile?.uid === uid);
}

/* ---------------------------- private calls ------------------------------ */
// A private call is a hidden voice channel "priv:<uidA>:<uidB>" (sorted ids).
const privKey = (a, b) => `priv:${[a, b].sort().join(":")}`;

function privParticipants(channel) {
  if (typeof channel !== "string" || !channel.startsWith("priv:")) return null;
  const parts = channel.slice(5).split(":");
  return parts.length === 2 ? parts : null;
}

/** Voice channels a given user may join: public ones + their own private calls. */
function canJoinVoice(channelId, uid) {
  if (channelIds().has(channelId)) return true;
  return !!privParticipants(channelId)?.includes(uid);
}

const isOnlineUid = (uid) => socketsOf(uid).length > 0;

const voiceCount = (channelId) => presenceList().filter((p) => p.voice === channelId).length;

/** channel -> { caller, callee, video, timer } while ringing. */
const ringing = new Map();
/** channel -> { start } once both people are connected. */
const activeCalls = new Map();

function emitToUid(uid, event, payload) {
  for (const s of socketsOf(uid)) s.emit(event, payload);
}

/** Writes a centered line into the DM history of both people (e.g. "Chamada perdida"). */
async function dmSystem(a, b, content) {
  try {
    const channel = dmKey(a, b);
    const saved = await insertMessage({
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      channel,
      user: { id: null, name: "Chamada", color: "#949ba4", avatar: null },
      content,
      kind: "system",
    });
    const message = { ...saved, channel };
    emitToUid(a, "chat:message", message);
    emitToUid(b, "chat:message", message);
  } catch (err) {
    console.error("[call] histórico:", err.message);
  }
}

const formatDuration = (ms) => {
  const total = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, "0");
  return `${m}:${s}`;
};

function stopRinging(channel) {
  const ring = ringing.get(channel);
  if (ring) clearTimeout(ring.timer);
  ringing.delete(channel);
  return ring;
}

/**
 * Called after anyone leaves/disconnects. Cancels an unanswered ring when the
 * caller gives up, and ends the call for both once someone hangs up.
 */
function settlePrivateCall(channel, leaverUid) {
  const pair = privParticipants(channel);
  if (!pair) return;
  const [a, b] = pair;
  const remaining = voiceCount(channel);

  const ring = ringing.get(channel);
  if (ring && leaverUid === ring.caller && remaining === 0) {
    stopRinging(channel);
    emitToUid(ring.callee, "call:cancelled", { channel });
    void dmSystem(a, b, `📞 Chamada perdida de ${nameOf(ring.caller)}`);
    return;
  }

  const active = activeCalls.get(channel);
  if (active && remaining <= 1) {
    activeCalls.delete(channel);
    // Phone-like behaviour: when one person hangs up, the call ends for both.
    const other = leaverUid === a ? b : a;
    emitToUid(other, "call:ended", { channel, by: nameOf(leaverUid) });
    void dmSystem(a, b, `📞 Chamada encerrada · ${formatDuration(Date.now() - active.start)}`);
  }
}

/* --------------------------------- socket -------------------------------- */
io.use(async (socket, next) => {
  try {
    const { token, avatar, adminPassword } = socket.handshake.auth ?? {};
    const isAdmin = typeof adminPassword === "string" && adminPassword === ADMIN_PASSWORD;

    let user;
    if (isAdmin) {
      // A conta reservada do administrador entra pela senha de admin.
      user = await upsertUser({ name: "Administrador", avatar, isAdmin: true });
    } else {
      // Perfis comuns precisam de uma sessão criada em /api/auth/login (nome + senha).
      user = await userFromToken(token);
      if (!user) return next(new Error("AUTH_REQUIRED"));
      socket.data.tokenHash = tokenHashOf(token);
    }
    socket.data.user = user;
    socket.data.profile = {
      uid: user.id,
      name: user.name,
      color: user.color,
      avatar: user.avatar,
      admin: user.is_admin || isAdmin,
      voice: null,
      flags: { muted: false, deafened: false },
    };
    next();
  } catch (err) {
    next(new Error(err.message || "Não foi possível entrar no servidor."));
  }
});

io.on("connection", async (socket) => {
  const profile = socket.data.profile;
  knownNames.set(profile.uid, profile.name);
  socket.emit("ready", { uid: profile.uid, name: profile.name, admin: profile.admin });
  try {
    socket.emit("chat:history", { channel: "geral", messages: await listMessages("geral") });
  } catch (err) {
    console.error("[socket] história:", err.message);
  }
  socket.emit("voice:channels", { channels: publicChannels() });
  const { joined } = broadcastPresence();
  for (const uid of joined) void systemMarker(nameOf(uid), "entrou na sala");
  pruneChannels();

  const requireAdmin = (ack) => {
    if (!profile.admin) {
      ack?.({ error: "Apenas administradores podem fazer isso." });
      return false;
    }
    return true;
  };

  const cleanAttachment = (raw) => {
    if (!raw || typeof raw !== "object") return null;
    let dataUrl = null;
    if (typeof raw.dataUrl === "string" && raw.dataUrl.startsWith("data:")) {
      if (raw.dataUrl.length > 17 * 1024 * 1024) return null;
      dataUrl = raw.dataUrl;
    }
    let url;
    if (typeof raw.url === "string" && raw.url.startsWith("https://") && raw.url.length <= 2048) {
      url = raw.url;
    }
    if (!dataUrl && !url) return null;
    const durationSec = Number(raw.durationSec);
    return {
      kind: raw.kind === "image" || raw.kind === "audio" ? raw.kind : "file",
      name: String(raw.name ?? "arquivo").slice(0, 180),
      mime: String(raw.mime ?? "application/octet-stream").slice(0, 120),
      size: Number(raw.size) || 0,
      ...(dataUrl ? { dataUrl } : {}),
      ...(url ? { url } : {}),
      ...(Number.isFinite(durationSec) ? { durationSec: Math.max(0, Math.min(3600, Math.round(durationSec))) } : {}),
    };
  };

  socket.on("chat:send", async (payload, ack) => {
    try {
      const content = String(payload?.content ?? "").slice(0, 4000);
      const attachment = cleanAttachment(payload?.attachment);
      if (!content.trim() && !attachment) return ack?.({ error: "Mensagem vazia." });
      const channel = String(payload?.channel ?? "geral");
      const isDm = channel.startsWith("dm:");
      if (isDm && !dmPeerFromChannel(channel, profile.uid)) {
        return ack?.({ error: "Conversa privada inválida." });
      }
      const saved = await insertMessage({
        id: String(payload?.clientId ?? `${profile.uid}-${Date.now()}`),
        channel: isDm ? channel : "geral",
        user: socket.data.user,
        content,
        attachment,
      });
      const message = { ...saved, channel: isDm ? channel : "geral", reactions: saved.reactions ?? {} };
      if (isDm) emitToUsers(channel, profile.uid, "chat:message", message);
      else io.emit("chat:message", message);
      ack?.({ ok: true, message });
    } catch (err) {
      console.error("[chat] envio:", err.message);
      ack?.({ error: "Não foi possível enviar a mensagem." });
    }
  });

  socket.on("chat:open", async ({ channel } = {}) => {
    if (typeof channel !== "string") return;
    if (channel === "geral" || dmPeerFromChannel(channel, profile.uid)) {
      try {
        socket.emit("chat:history", { channel, messages: await listMessages(channel) });
      } catch (err) {
        console.error("[chat] histórico privado:", err.message);
      }
    }
  });

  socket.on("chat:react", async ({ id, emoji } = {}) => {
    try {
      if (!id || !emoji) return;
      const reactions = await toggleReaction(String(id), profile.uid, emoji);
      if (reactions) io.emit("chat:reactions", { id, reactions });
    } catch (err) {
      console.error("[chat] reação:", err.message);
    }
  });

  socket.on("chat:delete", async ({ id } = {}, ack) => {
    try {
      const messageId = String(id ?? "");
      if (!messageId) return ack?.({ error: "Mensagem inválida." });

      const message = await getMessageById(messageId);
      if (!message) return ack?.({ error: "Mensagem não encontrada." });
      if (message.kind === "system") {
        return ack?.({ error: "Avisos do sistema não podem ser apagados." });
      }

      const channel = message.channel;
      const isDm = channel.startsWith("dm:");
      if (isDm && !dmPeerFromChannel(channel, profile.uid)) {
        return ack?.({ error: "Você não participa desta conversa." });
      }

      const isAuthor = String(message.authorId ?? "") === profile.uid;
      if (!isAuthor && !profile.admin) {
        return ack?.({ error: "Você só pode apagar as suas mensagens." });
      }

      await deleteMessageById(messageId);
      const deleted = { id: messageId, channel, deletedBy: profile.uid };
      if (isDm) emitToUsers(channel, profile.uid, "chat:deleted", deleted);
      else io.emit("chat:deleted", deleted);
      ack?.({ ok: true, ...deleted });
    } catch (err) {
      console.error("[chat] apagar:", err.message);
      ack?.({ error: "Não foi possível apagar a mensagem." });
    }
  });

  /** Updates the profile photo saved in the account and shows it to everyone. */
  socket.on("profile:update", async ({ avatar } = {}, ack) => {
    try {
      const picture =
        avatar === null
          ? null
          : typeof avatar === "string" && avatar.startsWith("data:image/") && avatar.length < 600_000
            ? avatar
            : undefined;
      if (picture === undefined) return ack?.({ error: "Imagem inválida." });
      await setUserAvatar(profile.uid, picture);
      for (const s of socketsOf(profile.uid)) {
        s.data.profile.avatar = picture;
        if (s.data.user) s.data.user.avatar = picture;
      }
      broadcastPresence();
      ack?.({ ok: true });
    } catch (err) {
      console.error("[perfil] foto:", err.message);
      ack?.({ error: "Não foi possível salvar a foto." });
    }
  });

  /** DM inbox: all private conversations of this user, newest first. */
  socket.on("dm:list", async ({ lastRead } = {}, ack) => {
    try {
      const list = await listDmConversations(profile.uid, lastRead && typeof lastRead === "object" ? lastRead : {});
      const online = new Set(presenceList().map((p) => p.uid));
      ack?.({
        ok: true,
        conversations: list
          .map((c) => ({ ...c, online: online.has(c.peerId) }))
          .sort((x, y) => y.lastTs - x.lastTs),
      });
    } catch (err) {
      console.error("[dm] lista:", err.message);
      ack?.({ error: "Não foi possível carregar as conversas." });
    }
  });

  // Reage ao clique em "Mensagem privada" sem depender de REST.
  socket.on("dm:peer", ({ uid } = {}) => {
    if (!uid || String(uid) === profile.uid) return;
    socket.emit("dm:peer", { uid, channel: dmKey(profile.uid, String(uid)) });
  });

  socket.on("voice:join", (channelId) => {
    if (typeof channelId !== "string" || !channelId || !canJoinVoice(channelId, profile.uid)) return;
    const previous = profile.voice;
    profile.voice = channelId;
    if (previous && previous !== channelId) settlePrivateCall(previous, profile.uid);

    // Callee picked up: stop ringing and start counting the call duration.
    const ring = ringing.get(channelId);
    if (ring && profile.uid === ring.callee) {
      stopRinging(channelId);
      activeCalls.set(channelId, { start: Date.now() });
      emitToUid(ring.caller, "call:accepted", { channel: channelId });
    }
    const dyn = dynamicChannels.get(channelId);
    if (dyn) dyn.everOccupied = true;
    socket.emit("voice:peers", { channel: channelId, peers: peersInVoice(channelId, profile.uid) });
    for (const s of sockets()) {
      const p = s.data.profile;
      if (p && p.voice === channelId && p.speaking) {
        socket.emit("voice:speaking", { uid: p.uid, speaking: true });
      }
    }
    broadcastPresence();
    pruneChannels();
  });

  socket.on("voice:leave", () => {
    if (!profile.voice) return;
    const left = profile.voice;
    profile.voice = null;
    profile.speaking = false;
    io.emit("voice:speaking", { uid: profile.uid, speaking: false });
    broadcastPresence();
    settlePrivateCall(left, profile.uid);
    pruneChannels();
  });

  /* --------------------------- private calls --------------------------- */
  socket.on("call:start", ({ to, video } = {}, ack) => {
    const peer = String(to ?? "");
    if (!peer || peer === profile.uid) return ack?.({ error: "Pessoa inválida." });
    if (!isOnlineUid(peer)) return ack?.({ error: `${nameOf(peer, "Essa pessoa")} está offline agora.` });

    const channel = privKey(profile.uid, peer);
    const busyRing = [...ringing.values()].find(
      (r) => (r.callee === peer || r.caller === peer) && privKey(r.caller, r.callee) !== channel
    );
    if (busyRing) return ack?.({ error: `${nameOf(peer)} está em outra ligação.` });

    stopRinging(channel);
    const timer = setTimeout(() => {
      if (!ringing.has(channel)) return;
      stopRinging(channel);
      emitToUid(peer, "call:cancelled", { channel });
      emitToUid(profile.uid, "call:missed", { channel, name: nameOf(peer) });
      void dmSystem(profile.uid, peer, `📞 Chamada perdida de ${profile.name}`);
    }, 35_000);
    ringing.set(channel, { caller: profile.uid, callee: peer, video: !!video, timer });

    emitToUid(peer, "call:incoming", {
      channel,
      from: profile.uid,
      name: profile.name,
      color: profile.color,
      avatar: profile.avatar ?? null,
      video: !!video,
    });
    ack?.({ ok: true, channel });
  });

  socket.on("call:decline", ({ channel } = {}) => {
    const ring = ringing.get(String(channel));
    if (!ring || ring.callee !== profile.uid) return;
    stopRinging(String(channel));
    emitToUid(ring.caller, "call:declined", { channel, name: profile.name });
    void dmSystem(ring.caller, ring.callee, `📞 ${profile.name} recusou a chamada`);
  });

  socket.on("voice:speaking", ({ speaking } = {}) => {
    if (!profile.voice) return;
    const muted = profile.flags.muted || profile.flags.deafened;
    profile.speaking = !muted && Boolean(speaking);
    io.emit("voice:speaking", { uid: profile.uid, speaking: profile.speaking });
  });

  /** Creates a call shared with everyone. It disappears when left empty. */
  socket.on("voice:create", ({ name, password } = {}, ack) => {
    const label = String(name ?? "").trim().slice(0, 32) || `Nova call ${dynamicChannels.size + 1}`;
    if (allChannels().some((c) => c.name.toLowerCase() === label.toLowerCase())) {
      return ack?.({ error: "Já existe uma call com esse nome." });
    }
    const id = `voz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const ch = {
      id,
      name: label,
      type: "voice",
      fixed: false,
      password: String(password ?? "").trim() || undefined,
      creatorUid: profile.uid,
      createdAt: Date.now(),
      everOccupied: false,
    };
    dynamicChannels.set(id, ch);
    broadcastChannels();
    ack?.({ ok: true, channel: publicChannels().find((c) => c.id === id) });
    console.log(`[voice] call "${label}" criada por ${profile.name}.`);
  });

  /** Admin panel: remove a dynamic call for everyone. Fixed ones are protected. */
  socket.on("voice:delete", ({ id } = {}, ack) => {
    if (!requireAdmin(ack)) return;
    if (!dynamicChannels.has(String(id))) return ack?.({ error: "Call não encontrada ou fixa." });
    dynamicChannels.delete(String(id));
    broadcastChannels();
    ack?.({ ok: true });
  });

  socket.on("rtc:signal", ({ to, data } = {}) => {
    if (!to || !data || !profile.voice) return;
    for (const target of socketsOf(String(to))) {
      target.emit("rtc:signal", { from: profile.uid, data });
    }
  });

  socket.on("rtc:media", ({ to, media } = {}) => {
    if (!to || !media || !profile.voice) return;
    for (const target of socketsOf(String(to))) {
      target.emit("rtc:media", { from: profile.uid, media });
    }
  });

  /* ------------------------------ admin ------------------------------ */
  socket.on("admin:mute", ({ uid, on } = {}, ack) => {
    if (!requireAdmin(ack)) return;
    for (const s of socketsOf(String(uid))) {
      s.data.profile.flags.muted = Boolean(on);
      s.emit("admin:notice", { kind: "mute", on: Boolean(on) });
    }
    broadcastPresence();
    ack?.({ ok: true });
  });

  socket.on("admin:deafen", ({ uid, on } = {}, ack) => {
    if (!requireAdmin(ack)) return;
    for (const s of socketsOf(String(uid))) {
      s.data.profile.flags.deafened = Boolean(on);
      s.emit("admin:notice", { kind: "deafen", on: Boolean(on) });
    }
    broadcastPresence();
    ack?.({ ok: true });
  });

  socket.on("admin:move", ({ uid, channelId } = {}, ack) => {
    if (!requireAdmin(ack)) return;
    if (!channelIds().has(String(channelId))) return ack?.({ error: "Canal inválido." });
    for (const s of socketsOf(String(uid))) {
      s.data.profile.voice = String(channelId);
      s.emit("admin:notice", { kind: "move", channelId });
    }
    broadcastPresence();
    ack?.({ ok: true });
  });

  socket.on("admin:disconnect", ({ uid } = {}, ack) => {
    if (!requireAdmin(ack)) return;
    const left = new Set();
    for (const s of socketsOf(String(uid))) {
      if (s.data.profile.voice) left.add(s.data.profile.voice);
      s.data.profile.voice = null;
      s.emit("admin:notice", { kind: "disconnect" });
    }
    broadcastPresence();
    for (const ch of left) settlePrivateCall(ch, String(uid));
    pruneChannels();
    ack?.({ ok: true });
  });

  socket.on("admin:kick", ({ uid } = {}, ack) => {
    if (!requireAdmin(ack)) return;
    for (const s of socketsOf(String(uid))) {
      s.emit("admin:kicked", { reason: "Você foi expulso por um administrador." });
      s.disconnect(true);
    }
    ack?.({ ok: true });
  });

  socket.on("admin:notice-ack", () => {});

  socket.on("disconnect", () => {
    if (profile.speaking) io.emit("voice:speaking", { uid: profile.uid, speaking: false });
    const { left } = broadcastPresence();
    for (const uid of left) void systemMarker(nameOf(uid, "Alguém"), "saiu da sala");
    if (profile.voice) settlePrivateCall(profile.voice, profile.uid);

    // Callee closed the site while it was ringing: tell the caller.
    if (!isOnlineUid(profile.uid)) {
      for (const [channel, ring] of ringing) {
        if (ring.callee !== profile.uid) continue;
        stopRinging(channel);
        emitToUid(ring.caller, "call:missed", { channel, name: profile.name });
        void dmSystem(ring.caller, ring.callee, `📞 Chamada perdida de ${nameOf(ring.caller)}`);
      }
    }
    pruneChannels();
  });
});

/* ----------------------- Render free-tier keep-alive ---------------------- */
let keepAliveTimer;
function startKeepAlive() {
  const externalUrl = process.env.RENDER_EXTERNAL_URL?.trim().replace(/\/+$/, "");
  if (!externalUrl) {
    console.log("[keep-alive] RENDER_EXTERNAL_URL ausente; auto-ping desativado.");
    return;
  }
  keepAliveTimer = setInterval(async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(`${externalUrl}/api/health`, { signal: controller.signal });
      console.log(`[keep-alive] /api/health -> ${response.status}`);
    } catch (err) {
      console.warn(`[keep-alive] ping falhou: ${err.message}`);
    } finally {
      clearTimeout(timeout);
    }
  }, 10 * 60_000);
  // The interval must not prevent a graceful process exit.
  keepAliveTimer.unref?.();
  console.log(`[keep-alive] Auto-ping ativado para ${externalUrl} (10 min).`);
}

function start() {
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`[gulocord] API em 0.0.0.0:${PORT} (Neon: ${isPersistent() ? "sim" : "não"})`);
    startKeepAlive();
  });
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[gulocord] ${signal}: encerrando com calma...`);
  if (keepAliveTimer) clearInterval(keepAliveTimer);

  const forceTimer = setTimeout(() => {
    console.error("[gulocord] Shutdown excedeu 15s; forçando encerramento.");
    process.exit(1);
  }, 15_000);
  forceTimer.unref?.();

  try {
    await new Promise((resolve) => io.close(() => resolve()));
    await closeDb();
    clearTimeout(forceTimer);
    console.log("[gulocord] Servidor e banco encerrados.");
    process.exit(0);
  } catch (err) {
    console.error("[gulocord] Erro no shutdown:", err.message);
    process.exit(1);
  }
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

initDb()
  .then(start)
  .catch((err) => {
    // Nunca derruba o serviço por causa do banco: o site/API continuam no ar.
    useMemory(err.message);
    start();
  });
