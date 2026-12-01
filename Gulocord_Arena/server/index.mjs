/**
 * GuloCord server — Express (static + API) + WebSocket (chat/presence/signaling) + Neon (pg).
 *
 * Run locally:  DATABASE_URL=postgres://... node server/index.mjs
 * On Render:    set DATABASE_URL, TURN_URL, TURN_USERNAME, TURN_CREDENTIAL, ADMIN_PASSWORD
 *               and start with: node server/index.mjs   (serves ../dist on the same port)
 */
import express from "express";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "EU!";
const MAX_PAYLOAD = 60 * 1024 * 1024; // attachments up to ~45 MB in base64

let pool;
if (process.env.USE_PG_MEM === "1") {
  // Local/CI testing without a real Postgres: in-memory pg-compatible adapter.
  const { newDb } = await import("pg-mem");
  const mem = newDb();
  mem.public.none(fs.readFileSync(path.join(__dirname, "schema.mem.sql"), "utf8"));
  pool = new (mem.adapters.createPg().Pool)();
} else {
  pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_URL?.includes("localhost")
      ? false
      : { rejectUnauthorized: false },
  });
}

const hash = (salt, text) =>
  crypto.createHash("sha256").update(salt + text).digest("hex");
const newId = (p) => `${p}_${crypto.randomBytes(8).toString("hex")}`;
const COLORS = ["#5865f2", "#eb459e", "#23a55a", "#f0b232", "#ed4245", "#00b0f4", "#9b59b6"];

/* ------------------------------ database ------------------------------ */
async function initDb() {
  if (process.env.USE_PG_MEM !== "1") {
    await pool.query(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
  }
  const { rows } = await pool.query("SELECT COUNT(*)::int AS c FROM channels");
  if (rows[0].c === 0) {
    const seed = [
      ["geral", "geral", "text", null, 0],
      ["voz-1", "Voz 1", "voice", null, 1],
      ["voz-2", "Voz 2", "voice", null, 2],
      ["voz-3", "Voz 3", "voice", null, 3],
    ];
    for (const [id, name, type, password, position] of seed) {
      await pool.query(
        "INSERT INTO channels(id,name,type,password,position) VALUES ($1,$2,$3,$4,$5)",
        [id, name, type, password, position]
      );
    }
  }
  // Reserved admin account (cannot log in by name from the client).
  const { rows: adminExists } = await pool.query(
    "SELECT id FROM users WHERE name_lower='administrador'"
  );
  if (!adminExists.length) {
    await pool.query(
      `INSERT INTO users(id,name,name_lower,salt,hash,color,is_admin,created_at)
       VALUES ('admin','Administrador','administrador',$1,$2,'#ed4245',true,$3)`,
      [crypto.randomBytes(16).toString("hex"), hash("admin-fixed-salt", ADMIN_PASSWORD), Date.now()]
    );
  }
}

const publicUser = (r) => ({
  id: r.id,
  name: r.name,
  color: r.color,
  avatar: r.avatar ?? null,
  isAdmin: r.is_admin,
  createdAt: Number(r.created_at),
});

async function listChannels() {
  const { rows } = await pool.query(
    "SELECT id,name,type,password,position FROM channels ORDER BY position,id"
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    password: r.password ?? undefined,
  }));
}

async function history(channelId, limit = 200) {
  const { rows } = await pool.query(
    `SELECT m.id, m.author AS authorid, m.content, m.attachment, m.reactions, m.created_at AS ts
     FROM messages m WHERE m.channel = $1 ORDER BY m.created_at DESC LIMIT $2`,
    [channelId, limit]
  );
  return rows
    .reverse()
    .map((r) => ({
      id: r.id,
      authorId: r.authorid,
      content: r.content,
      ts: Number(r.ts),
      attachment: r.attachment ?? undefined,
      reactions: (r.reactions ?? []).map((x) => ({ ...x })),
    }));
}

/* --------------------------- realtime state --------------------------- */
const sessions = new Map(); // token -> userId
const clients = new Map(); // ws -> { userId, token, admin }
let voice = {}; // channelId -> userId[]
let flags = {}; // userId -> { serverMuted, serverDeafened }

const iceservers = [];
if (process.env.STUN_URL) iceservers.push({ urls: process.env.STUN_URL });
else iceservers.push({ urls: "stun:stun.l.google.com:19302" });
if (process.env.TURN_URL) {
  iceservers.push({
    urls: process.env.TURN_URL,
    username: process.env.TURN_USERNAME,
    credential: process.env.TURN_CREDENTIAL,
  });
}

function send(ws, obj) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}
function broadcast(obj, exceptWs = null) {
  const raw = JSON.stringify(obj);
  for (const ws of clients.keys()) {
    if (ws !== exceptWs && ws.readyState === ws.OPEN) ws.send(raw);
  }
}
async function pushPresence() {
  const ids = [...new Set([...clients.values()].map((c) => c.userId))];
  if (!ids.length) return broadcast({ t: "online", users: [] });
  const { rows } = await pool.query(
    "SELECT id,name,color,avatar,is_admin FROM users WHERE id = ANY($1)",
    [ids]
  );
  broadcast({ t: "online", users: rows.map(publicUser) });
}
function pushVoice() {
  broadcast({ t: "voice", voice });
}
function pushFlags() {
  broadcast({ t: "flags", flags });
}

/* ------------------------------ handlers ------------------------------ */
async function handle(ws, m) {
  const client = clients.get(ws);

  if (m.t === "auth") {
    let userRow = null;
    let token = null;
    let admin = false;

    if (m.token && sessions.has(m.token)) {
      token = m.token;
      const uid = sessions.get(token);
      const { rows } = await pool.query("SELECT * FROM users WHERE id=$1", [uid]);
      userRow = rows[0] ?? null;
      admin = client?.admin ?? userRow?.is_admin === true;
    } else if (m.adminPassword !== undefined) {
      if (m.adminPassword !== ADMIN_PASSWORD) return send(ws, { t: "error", rid: m.rid, error: "Senha de administrador incorreta." });
      admin = true;
      token = newId("tok");
      sessions.set(token, "admin");
      const { rows } = await pool.query("SELECT * FROM users WHERE id='admin'");
      userRow = rows[0];
    } else if (m.asAdmin && client?.admin) {
      token = newId("tok");
      sessions.set(token, "admin");
      const { rows } = await pool.query("SELECT * FROM users WHERE id='admin'");
      userRow = rows[0];
    } else if (m.name && m.password !== undefined) {
      const name = String(m.name).trim();
      if (name.length < 2) return send(ws, { t: "error", rid: m.rid, error: "O nome precisa ter pelo menos 2 caracteres." });
      if (name.toLowerCase() === "administrador") return send(ws, { t: "error", rid: m.rid, error: "Este nome é reservado." });
      const { rows } = await pool.query("SELECT * FROM users WHERE name_lower=$1", [name.toLowerCase()]);
      const existing = rows[0];
      if (existing) {
        // Login por nome + foto (sem senha), como pedido no app.
        if (existing.is_admin) return send(ws, { t: "error", rid: m.rid, error: "Este nome é reservado." });
        if (m.avatar !== undefined) {
          await pool.query("UPDATE users SET avatar=$1 WHERE id=$2", [m.avatar ?? null, existing.id]);
          existing.avatar = m.avatar ?? null;
        }
        userRow = existing;
      } else {
        // Conta nova: senha opcional (só usada se quiser proteger o nome depois).
        const pw = String(m.password || crypto.randomBytes(12).toString("hex"));
        const salt = crypto.randomBytes(16).toString("hex");
        const id = newId("u");
        const color = COLORS[Math.floor(Math.random() * COLORS.length)];
        await pool.query(
          `INSERT INTO users(id,name,name_lower,salt,hash,color,avatar,is_admin,created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,false,$8)`,
          [id, name, name.toLowerCase(), salt, hash(salt, pw), color, m.avatar ?? null, Date.now()]
        );
        const { rows: r2 } = await pool.query("SELECT * FROM users WHERE id=$1", [id]);
        userRow = r2[0];
      }
      token = newId("tok");
      sessions.set(token, userRow.id);
    } else {
      return send(ws, { t: "error", rid: m.rid, error: "Informe nome e senha, token ou senha de admin." });
    }

    if (!userRow) return send(ws, { t: "error", rid: m.rid, error: "Sessão inválida." });

    clients.set(ws, { userId: userRow.id, token, admin });
    const channels = await listChannels();
    const geral = channels.find((c) => c.type === "text");
    send(ws, {
      t: "hello",
      rid: m.rid,
      token,
      admin,
      user: publicUser(userRow),
      channels,
      messages: { [geral?.id ?? "geral"]: await history(geral?.id ?? "geral") },
      voice,
      flags,
      iceservers,
    });
    await pushPresence();
    return;
  }

  if (!client) return send(ws, { t: "error", rid: m.rid, error: "Faça login primeiro." });

  switch (m.t) {
    case "msg": {
      const channel = String(m.channel || "geral");
      const content = String(m.content ?? "").slice(0, 4000);
      const attachment = m.attachment ?? null;
      if (!content && !attachment) return;
      const id = newId("m");
      const ts = Date.now();
      await pool.query(
        "INSERT INTO messages(id,channel,author,content,attachment,reactions,created_at) VALUES ($1,$2,$3,$4,$5,'[]',$6)",
        [id, channel, client.userId, content, attachment, ts]
      );
      broadcast({ t: "msg", message: { id, authorId: client.userId, content, ts, attachment: attachment ?? undefined, reactions: [] } });
      return;
    }
    case "react": {
      const { rows } = await pool.query("SELECT reactions FROM messages WHERE id=$1", [m.messageId]);
      if (!rows[0]) return;
      const reactions = rows[0].reactions || [];
      const idx = reactions.findIndex((r) => r.emoji === m.emoji);
      if (idx === -1) reactions.push({ emoji: m.emoji, count: 1, users: [client.userId] });
      else {
        const r = reactions[idx];
        const has = (r.users ?? []).includes(client.userId);
        r.users = has ? r.users.filter((u) => u !== client.userId) : [...(r.users ?? []), client.userId];
        r.count = r.users.length;
        if (!r.count) reactions.splice(idx, 1);
      }
      await pool.query("UPDATE messages SET reactions=$1 WHERE id=$2", [JSON.stringify(reactions), m.messageId]);
      broadcast({ t: "react", messageId: m.messageId, reactions: reactions.map(({ emoji, count, users }) => ({ emoji, count, byMe: false, users })) });
      return;
    }
    case "voice": {
      const channels = await listChannels();
      const ch = channels.find((c) => c.id === m.channelId && c.type === "voice");
      if (!ch) return send(ws, { t: "error", rid: m.rid, error: "Canal não encontrado." });
      if (m.action === "join") {
        if (ch.password && ch.password !== m.password)
          return send(ws, { t: "error", rid: m.rid, error: "Senha incorreta para esta call." });
        for (const [cid, ids] of Object.entries(voice)) voice[cid] = ids.filter((u) => u !== client.userId);
        voice[ch.id] = [...(voice[ch.id] ?? []), client.userId];
        pushVoice();
        return send(ws, { t: "voice_ok", rid: m.rid, channelId: ch.id });
      }
      if (m.action === "leave") {
        for (const [cid, ids] of Object.entries(voice)) voice[cid] = ids.filter((u) => u !== client.userId);
        pushVoice();
        return send(ws, { t: "voice_ok", rid: m.rid, channelId: null });
      }
      return;
    }
    case "rtc": {
      const target = [...clients.entries()].find(([, c]) => c.userId === m.to);
      if (target) send(target[0], { t: "rtc", from: client.userId, data: m.data });
      return;
    }
    case "chan": {
      if (m.action === "add") {
        const name = String(m.name || "").trim().slice(0, 32);
        if (!name) return send(ws, { t: "error", rid: m.rid, error: "Digite um nome para o canal." });
        const channels = await listChannels();
        if (channels.some((c) => c.name.toLowerCase() === name.toLowerCase()))
          return send(ws, { t: "error", rid: m.rid, error: "Já existe um canal com esse nome." });
        const id = newId("voz");
        const password = String(m.password || "").trim() || null;
        await pool.query(
          "INSERT INTO channels(id,name,type,password,position) VALUES ($1,$2,'voice',$3,$4)",
          [id, name, password, channels.length]
        );
        voice[id] = [];
        broadcast({ t: "channels", channels: await listChannels() });
        pushVoice();
        return send(ws, { t: "chan_ok", rid: m.rid, id });
      }
      if (m.action === "del") {
        if (!client.admin) return send(ws, { t: "error", rid: m.rid, error: "Apenas administradores podem excluir canais." });
        await pool.query("DELETE FROM channels WHERE id=$1 AND type='voice'", [m.id]);
        delete voice[m.id];
        broadcast({ t: "channels", channels: await listChannels() });
        pushVoice();
        return send(ws, { t: "chan_ok", rid: m.rid });
      }
      return;
    }
    case "profile": {
      if (m.avatar !== undefined) {
        await pool.query("UPDATE users SET avatar=$1 WHERE id=$2", [m.avatar ?? null, client.userId]);
        broadcast({ t: "me", user: publicUser((await pool.query("SELECT * FROM users WHERE id=$1", [client.userId])).rows[0]) });
      }
      return;
    }
    case "admin": {
      if (!client.admin) return send(ws, { t: "error", rid: m.rid, error: "Acesso negado." });
      if (m.action === "list") {
        const { rows } = await pool.query(
          "SELECT id,name,color,avatar,created_at,is_admin FROM users WHERE is_admin=false ORDER BY created_at DESC"
        );
        return send(ws, { t: "admin_users", rid: m.rid, users: rows.map(publicUser) });
      }
      if (m.action === "del_user") {
        await pool.query("DELETE FROM users WHERE id=$1 AND is_admin=false", [m.id]);
        for (const [tok, uid] of sessions) if (uid === m.id) sessions.delete(tok);
        for (const [ws2, c] of clients) if (c.userId === m.id) { clients.delete(ws2); try { ws2.close(); } catch {} }
        broadcast({ t: "channels", channels: await listChannels() });
        await pushPresence();
        return send(ws, { t: "admin_ok", rid: m.rid });
      }
      if (m.action === "mute" || m.action === "deafen") {
        const f = flags[m.userId] ?? {};
        if (m.action === "mute") f.serverMuted = !!m.on; else f.serverDeafened = !!m.on;
        flags[m.userId] = f;
        pushFlags();
        return send(ws, { t: "admin_ok", rid: m.rid });
      }
      if (m.action === "move" || m.action === "kick") {
        for (const [cid, ids] of Object.entries(voice)) voice[cid] = ids.filter((u) => u !== m.userId);
        if (m.action === "move" && m.channelId) voice[m.channelId] = [...(voice[m.channelId] ?? []), m.userId];
        pushVoice();
        if (m.action === "kick") {
          for (const [ws2, c] of clients) if (c.userId === m.userId) { send(ws2, { t: "kicked" }); try { ws2.close(); } catch {} }
        }
        return send(ws, { t: "admin_ok", rid: m.rid });
      }
      return;
    }
    case "ping":
      return send(ws, { t: "pong", rid: m.rid });
  }
}

/* ------------------------------- server ------------------------------- */
const app = express();
app.use(express.json({ limit: "50mb" }));

app.get("/api/health", (_req, res) => res.json({ ok: true }));

const dist = path.join(__dirname, "..", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: MAX_PAYLOAD });

wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    if (raw.length > MAX_PAYLOAD) return ws.close(1009, "payload too large");
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    handle(ws, m).catch((err) => {
      console.error(err);
      send(ws, { t: "error", rid: m.rid, error: "Erro interno do servidor." });
    });
  });
  ws.on("close", () => {
    const c = clients.get(ws);
    clients.delete(ws);
    if (c) {
      if (c.token) sessions.delete(c.token);
      let changed = false;
      for (const [cid, ids] of Object.entries(voice)) {
        const next = ids.filter((u) => u !== c.userId);
        if (next.length !== ids.length) { voice[cid] = next; changed = true; }
      }
      if (changed) pushVoice();
      pushPresence().catch(() => {});
    }
  });
});

initDb()
  .then(() => {
    server.listen(PORT, () => console.log(`GuloCord server on :${PORT}`));
  })
  .catch((err) => {
    console.error("Falha ao conectar no banco:", err.message);
    process.exit(1);
  });
