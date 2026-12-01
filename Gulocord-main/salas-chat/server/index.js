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
  persistent,
  upsertUser,
  listUsers,
  deleteUser,
  listMessages,
  insertMessage,
  toggleReaction,
} from "./db.js";

const PORT = Number(process.env.PORT || 8787);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "EU!";
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN?.trim() || "*";
const origins = CLIENT_ORIGIN === "*" ? true : CLIENT_ORIGIN.split(",").map((s) => s.trim());

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: origins }));
app.use(express.json({ limit: "18mb" }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: origins, methods: ["GET", "POST"] },
  maxHttpBufferSize: 18 * 1024 * 1024,
  // Tolera oscilações de rede/proxy do Render sem derrubar a call.
  pingInterval: 20000,
  pingTimeout: 30000,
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
    persistent,
    connections: io.engine.clientsCount,
    turnConfigured: Boolean(
      process.env.TURN_URL || (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN)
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
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
/* ----------------------- frontend no mesmo serviço ----------------------- */
// Se `npm run build` gerou dist/ na raiz, o próprio backend serve o site.
// Assim dá para publicar tudo em UM único Web Service no Render.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, "../dist");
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

const broadcastPresence = () => io.emit("presence", presenceList());

const peersInVoice = (channelId, exceptUid) =>
  presenceList()
    .filter((p) => p.voice === channelId && p.uid !== exceptUid)
    .map((p) => p.uid);

function socketsOf(uid) {
  return sockets().filter((s) => s.data.profile?.uid === uid);
}

/* --------------------------------- socket -------------------------------- */
io.use(async (socket, next) => {
  try {
    const { name, avatar, adminPassword } = socket.handshake.auth ?? {};
    const isAdmin = typeof adminPassword === "string" && adminPassword === ADMIN_PASSWORD;
    const user = await upsertUser({ name, avatar, isAdmin });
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
  socket.emit("ready", { uid: profile.uid, name: profile.name, admin: profile.admin });
  try {
    socket.emit("chat:history", { channel: "geral", messages: await listMessages("geral") });
  } catch (err) {
    console.error("[socket] história:", err.message);
  }
  broadcastPresence();

  const requireAdmin = (ack) => {
    if (!profile.admin) {
      ack?.({ error: "Apenas administradores podem fazer isso." });
      return false;
    }
    return true;
  };

  const cleanAttachment = (raw) => {
    if (!raw || typeof raw !== "object") return null;
    if (typeof raw.dataUrl !== "string" || !raw.dataUrl.startsWith("data:")) return null;
    if (raw.dataUrl.length > 17 * 1024 * 1024) return null;
    return {
      kind: raw.kind === "image" ? "image" : "file",
      name: String(raw.name ?? "arquivo").slice(0, 180),
      mime: String(raw.mime ?? "application/octet-stream").slice(0, 120),
      size: Number(raw.size) || 0,
      dataUrl: raw.dataUrl,
    };
  };

  socket.on("chat:send", async (payload, ack) => {
    try {
      const content = String(payload?.content ?? "").slice(0, 4000);
      const attachment = cleanAttachment(payload?.attachment);
      if (!content.trim() && !attachment) return ack?.({ error: "Mensagem vazia." });
      const saved = await insertMessage({
        id: String(payload?.clientId ?? `${profile.uid}-${Date.now()}`),
        channel: "geral",
        user: socket.data.user,
        content,
        attachment,
      });
      const message = { ...saved, reactions: saved.reactions ?? {} };
      io.emit("chat:message", message);
      ack?.({ ok: true, message });
    } catch (err) {
      console.error("[chat] envio:", err.message);
      ack?.({ error: "Não foi possível enviar a mensagem." });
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

  socket.on("voice:join", (channelId) => {
    if (typeof channelId !== "string" || !channelId) return;
    profile.voice = channelId;
    socket.emit("voice:peers", { channel: channelId, peers: peersInVoice(channelId, profile.uid) });
    broadcastPresence();
  });

  socket.on("voice:leave", () => {
    if (!profile.voice) return;
    profile.voice = null;
    broadcastPresence();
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
    for (const s of socketsOf(String(uid))) {
      s.data.profile.voice = String(channelId);
      s.emit("admin:notice", { kind: "move", channelId });
    }
    broadcastPresence();
    ack?.({ ok: true });
  });

  socket.on("admin:disconnect", ({ uid } = {}, ack) => {
    if (!requireAdmin(ack)) return;
    for (const s of socketsOf(String(uid))) {
      s.data.profile.voice = null;
      s.emit("admin:notice", { kind: "disconnect" });
    }
    broadcastPresence();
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
    broadcastPresence();
  });
});

// Mantém o serviço acordado no plano free (o Render dorme após ~15 min sem requisições).
function startKeepAlive() {
  const url = process.env.RENDER_EXTERNAL_URL;
  if (!url) return;
  setInterval(() => {
    fetch(`${url}/api/health`).catch(() => {});
  }, 10 * 60 * 1000).unref();
}

// Render envia SIGTERM ao reiniciar/redeploy: fecha com calma para os clientes reconectarem.
process.on("SIGTERM", () => {
  console.log("[gulocord] SIGTERM recebido, encerrando...");
  io.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
});

initDb()
  .then(() => {
    server.listen(PORT, "0.0.0.0", () => {
      console.log(`[gulocord] API em http://localhost:${PORT} (Neon: ${persistent ? "sim" : "não"})`);
      startKeepAlive();
    });
  })
  .catch((err) => {
    console.error("Falha ao iniciar banco:", err);
    process.exit(1);
  });
