const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const MAX_CLIENTS = 30;
const MAX_B64 = 7000000; // ~5 MB de arquivo em base64
const HISTORY_LIMIT = 100;   // mensagens mostradas por chat ao entrar
const KEEP_PER_CHAT = 500;   // mensagens guardadas por chat (as mais antigas sao apagadas)

// ---------- historico de mensagens (opcional: precisa de DATABASE_URL) ----------
let pool = null;
if (process.env.DATABASE_URL) {
  const { Pool } = require('pg');
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 3,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 15000,
  });
  pool.on('error', (e) => console.error('Erro no banco:', e.message));
  pool.query(`CREATE TABLE IF NOT EXISTS messages (
      id BIGSERIAL PRIMARY KEY, ch SMALLINT NOT NULL, name TEXT NOT NULL,
      color TEXT NOT NULL, text TEXT NOT NULL, ts BIGINT NOT NULL)`)
    .then(() => pool.query('CREATE INDEX IF NOT EXISTS messages_ch_id ON messages (ch, id)'))
    .then(() => pool.query('DELETE FROM messages WHERE ch > 3')) // calls criadas somem quando o servidor reinicia
    .then(() => console.log('Historico de mensagens ligado (banco conectado).'))
    .catch((e) => console.error('Nao foi possivel preparar o banco:', e.message));
} else {
  console.log('DATABASE_URL nao definida: as mensagens NAO serao salvas.');
}
let inserts = 0;
let msgCounter = 0;
const recent = new Map(); // mid -> { owner, ch, dbId }: guarda quem mandou cada mensagem recente, para poder apagar
async function saveMessage(ch, name, color, text, ts) {
  if (!pool) return null;
  try {
    const ins = await pool.query('INSERT INTO messages (ch, name, color, text, ts) VALUES ($1, $2, $3, $4, $5) RETURNING id', [ch, name, color, text, ts]);
    if (++inserts % 50 === 0) {
      await pool.query(
        'DELETE FROM messages WHERE ch = $1 AND id < COALESCE((SELECT id FROM messages WHERE ch = $1 ORDER BY id DESC OFFSET $2 LIMIT 1), 0)',
        [ch, KEEP_PER_CHAT - 1]);
    }
    return Number(ins.rows[0].id);
  } catch (e) { console.error('Erro ao salvar mensagem:', e.message); return null; }
}
async function loadHistory(chs) {
  if (!pool) return [];
  try {
    const out = [];
    for (const ch of chs) {
      const r = await pool.query('SELECT id, ch, name, color, text, ts FROM messages WHERE ch = $1 ORDER BY id DESC LIMIT $2', [ch, HISTORY_LIMIT]);
      out.push(...r.rows.reverse().map((x) => ({ id: Number(x.id), ch: x.ch, name: x.name, color: x.color, text: x.text, ts: Number(x.ts) })));
    }
    return out;
  } catch (e) { console.error('Erro ao ler historico:', e.message); return []; }
}

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (req, res) => res.send('ok'));

// Servidores ICE para voz/tela. STUN gratuito por padrao; TURN e opcional.
app.get('/config', (req, res) => {
  const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL.split(','),
      username: process.env.TURN_USER || '',
      credential: process.env.TURN_PASS || '',
    });
  }
  res.json({ iceServers });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 * 1024 });

const clients = new Map(); // id -> { ws, name, color, voice, sharing, admin, hits }

// ---------- calls (canais de voz + chat de texto de cada um) ----------
const MAX_CALLS = 12;
const calls = new Map(); // id -> { id, name, def, owner, emptySince }
for (let i = 1; i <= 3; i++) calls.set(i, { id: i, name: 'Voz ' + i, def: true, owner: null, emptySince: null });
let nextCallId = 4;
function callList() {
  return [...calls.values()].map((c) => ({ id: c.id, name: c.name, def: c.def, owner: c.owner, locked: !!c.hash }));
}
function hashPw(pw, salt) { return crypto.scryptSync(String(pw), salt, 32).toString('hex'); }
function checkPw(call, pw) {
  if (!call.hash) return true;
  const a = Buffer.from(hashPw(pw || '', call.salt), 'hex');
  const b = Buffer.from(call.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
// quem pode ler o chat de uma call: todos, exceto calls com senha (so quem digitou a senha)
function canSee(c, ch) {
  if (ch === 0) return true;
  const call = calls.get(ch);
  return !call || !call.hash || c.unlocked.has(ch);
}
function broadcastCh(ch, obj) {
  const data = JSON.stringify(obj);
  for (const c of clients.values()) if (canSee(c, ch)) sendRaw(c.ws, data);
}
function historyChannels() {
  return [0, ...[...calls.values()].filter((c) => !c.hash).map((c) => c.id)];
}
function callMembers(callId) {
  let n = 0;
  for (const c of clients.values()) if (c.voice === callId) n++;
  return n;
}
function validCh(ch) { return ch === 0 || calls.has(ch); }
function deleteCall(callId) {
  const call = calls.get(callId);
  if (!call || call.def) return;
  calls.delete(callId);
  for (const c of clients.values()) {
    if (c.voice === callId) {
      c.voice = 0; c.muted = false; c.deaf = false; c.sharing = false;
      send(c.ws, { t: 'callclosed', id: callId });
    }
  }
  if (pool) pool.query('DELETE FROM messages WHERE ch = $1', [callId]).catch((e) => console.error('Erro ao apagar call:', e.message));
  broadcast({ t: 'calls', calls: callList() });
  broadcast({ t: 'roster', peers: roster() });
}
// calls criadas por pessoas somem quando todo mundo sai (5 s de tolerancia);
// se ninguem chegar a entrar, somem depois de 2 minutos
setInterval(() => {
  const now = Date.now();
  for (const call of [...calls.values()]) {
    if (call.def) continue;
    if (callMembers(call.id) > 0) { call.everJoined = true; call.emptySince = null; continue; }
    if (call.emptySince === null) call.emptySince = now;
    const limit = call.everJoined ? 5000 : 120000;
    if (now - call.emptySince > limit) deleteCall(call.id);
  }
}, 2000);

// envia texto ja pronto; derruba quem esta lento demais para nao acumular memoria
function sendRaw(ws, data) {
  if (ws.readyState !== 1) return;
  if (ws.bufferedAmount > 16 * 1024 * 1024) { ws.terminate(); return; }
  ws.send(data);
}
function send(ws, obj) {
  sendRaw(ws, JSON.stringify(obj));
}
function broadcast(obj) {
  const data = JSON.stringify(obj); // converte uma vez so (importante para arquivos grandes)
  for (const c of clients.values()) sendRaw(c.ws, data);
}
function roster() {
  return [...clients].map(([id, c]) => ({
    id, name: c.name, color: c.color, voice: c.voice, sharing: c.sharing,
    muted: !!c.muted, deaf: !!c.deaf,
  }));
}
// Foto de perfil: imagem pequena em data URL (o cliente reduz para 96x96)
function cleanAvatar(a) {
  return typeof a === 'string' && a.length <= 60000 &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(a) ? a : '';
}
function avatarMap() {
  const out = {};
  for (const [id, c] of clients) if (c.avatar) out[id] = c.avatar;
  return out;
}
function clean(s, max) {
  return String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

wss.on('connection', (ws) => {
  const id = crypto.randomUUID().slice(0, 8);
  let joined = false;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;

    if (m.t === 'join' && !joined) {
      if (clients.size >= MAX_CLIENTS) {
        send(ws, { t: 'full' });
        ws.close();
        return;
      }
      const name = clean(m.name, 20) || 'Anonimo';
      const color = /^#[0-9a-fA-F]{6}$/.test(m.color) ? m.color : '#5865f2';
      const admin = !!ADMIN_PASSWORD && typeof m.adminPass === 'string' && m.adminPass === ADMIN_PASSWORD;
      clients.set(id, { ws, name, color, voice: 0, sharing: false, admin, hits: [], lastFile: 0, avatar: cleanAvatar(m.avatar), lastAvatar: 0, lastCreate: 0, unlocked: new Set(), pwFails: [] });
      joined = true;
      send(ws, { t: 'welcome', id, admin, peers: roster(), avatars: avatarMap(), calls: callList() });
      if (clients.get(id).avatar) broadcast({ t: 'avatar', id, avatar: clients.get(id).avatar });
      loadHistory(historyChannels()).then((msgs) => { if (msgs.length) send(ws, { t: 'history', msgs }); });
      broadcast({ t: 'roster', peers: roster() });
      broadcast({ t: 'sys', text: name + ' entrou na sala' });
      return;
    }
    if (!joined) return;
    const me = clients.get(id);

    // limite simples: no maximo 30 mensagens por 5 segundos
    const now = Date.now();
    me.hits = me.hits.filter((x) => now - x < 5000);
    if (me.hits.length >= 30) return;
    me.hits.push(now);

    switch (m.t) {
      case 'delmsg': {
        // quem mandou apaga a propria mensagem; o administrador apaga qualquer uma
        const mid = String(m.mid || '');
        const entry = recent.get(mid);
        if (entry) {
          if (entry.owner !== id && !me.admin) return;
          recent.delete(mid);
          if (pool && entry.dbId) pool.query('DELETE FROM messages WHERE id = $1', [entry.dbId]).catch((e) => console.error('Erro ao apagar mensagem:', e.message));
          broadcastCh(entry.ch, { t: 'deleted', mids: entry.dbId ? [mid, 'd' + entry.dbId] : [mid] });
        } else if (/^d\d+$/.test(mid) && me.admin && pool) {
          // mensagem antiga (do historico): so o administrador
          const dbId = Number(mid.slice(1));
          let live = null;
          for (const [k, v] of recent) if (v.dbId === dbId) live = k;
          pool.query('DELETE FROM messages WHERE id = $1 RETURNING ch', [dbId]).then((r) => {
            if (!r.rows[0]) return;
            if (live) recent.delete(live);
            broadcastCh(r.rows[0].ch, { t: 'deleted', mids: live ? [mid, live] : [mid] });
          }).catch((e) => console.error('Erro ao apagar mensagem:', e.message));
        }
        break;
      }
      case 'ping': break; // so existe para o Render ver trafego de entrada e nao desligar o servidor por inatividade
      case 'chat': {
        const text = clean(m.text, 500);
        let file = null;
        if (m.file && typeof m.file === 'object') {
          const kind = m.file.kind;
          const data = m.file.data;
          if (!['image', 'audio', 'file'].includes(kind)) return;
          if (typeof data !== 'string' || data.length > MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(data)) return;
          let mime = String(m.file.mime || '');
          if (kind === 'image' && !/^image\/(png|jpeg|gif|webp)$/.test(mime)) return;
          if (kind === 'audio' && !/^audio\/(webm|ogg|mp4|mpeg|wav|x-m4a|aac)$/.test(mime)) return;
          if (kind === 'file') mime = 'application/octet-stream';
          if (now - me.lastFile < 800) return; // no maximo um anexo a cada 0,8 s
          me.lastFile = now;
          file = { kind, name: clean(m.file.name, 100) || 'arquivo', mime, data };
        }
        if (!text && !file) return;
        // ch: 0 = chat geral; 1, 2, 3 = chat de texto de cada call
        const ch = Number.isInteger(m.ch) ? m.ch : 0;
        if (!validCh(ch)) return;
        if (!canSee(me, ch)) { send(ws, { t: 'locked', id: ch }); return; }
        const mid = 'm' + (++msgCounter);
        recent.set(mid, { owner: id, ch, dbId: null });
        if (recent.size > 2000) recent.delete(recent.keys().next().value);
        broadcastCh(ch, { t: 'chat', id, mid, name: me.name, color: me.color, text, file, ch, ts: now });
        if (text) {
          saveMessage(ch, me.name, me.color, text, now).then((dbId) => {
            const r = recent.get(mid);
            if (r && dbId) r.dbId = dbId;
            else if (!r && dbId && pool) pool.query('DELETE FROM messages WHERE id = $1', [dbId]).catch(() => {}); // apagada antes de salvar
          });
        }
        break;
      }
      case 'clearhistory': {
        if (!me.admin) return;
        const ch = Number.isInteger(m.ch) ? m.ch : 0;
        if (!validCh(ch)) return;
        if (pool) pool.query('DELETE FROM messages WHERE ch = $1', [ch]).catch((e) => console.error('Erro ao limpar:', e.message));
        broadcastCh(ch, { t: 'cleared', ch });
        break;
      }
      case 'createcall': {
        if (now - me.lastCreate < 3000) return;
        if (calls.size >= MAX_CALLS) { send(ws, { t: 'calls_full' }); return; }
        me.lastCreate = now;
        const callId = nextCallId++;
        const name = clean(m.name, 24) || ('Call ' + callId);
        const call = { id: callId, name, def: false, owner: id, emptySince: now, everJoined: false, salt: null, hash: null };
        const pw = typeof m.password === 'string' ? m.password.slice(0, 32) : '';
        if (pw) { call.salt = crypto.randomBytes(8).toString('hex'); call.hash = hashPw(pw, call.salt); }
        calls.set(callId, call);
        me.unlocked.add(callId); // quem cria ja tem acesso
        broadcast({ t: 'calls', calls: callList() });
        send(ws, { t: 'created', id: callId });
        break;
      }
      case 'unlock': {
        const call = calls.get(m.id);
        if (!call) return;
        if (call.hash) {
          me.pwFails = me.pwFails.filter((x) => now - x < 60000);
          if (me.pwFails.length >= 5) { send(ws, { t: 'toomany' }); return; }
          if (!checkPw(call, m.password)) { me.pwFails.push(now); send(ws, { t: 'badpass', id: call.id }); return; }
        }
        me.unlocked.add(call.id);
        send(ws, { t: 'unlocked', id: call.id });
        loadHistory([call.id]).then((msgs) => { if (msgs.length) send(ws, { t: 'history', msgs, partial: true }); });
        break;
      }
      case 'deletecall': {
        const call = calls.get(m.id);
        if (!call || call.def) return;
        if (!me.admin && call.owner !== id) return;
        deleteCall(call.id);
        break;
      }
      case 'avatar': {
        if (now - me.lastAvatar < 2000) return;
        me.lastAvatar = now;
        me.avatar = cleanAvatar(m.data);
        broadcast({ t: 'avatar', id, avatar: me.avatar });
        break;
      }
      case 'state': {
        // voice: 0 = fora da voz; 1, 2 ou 3 = canal de voz (true vem de versoes antigas = canal 1)
        const oldV = me.voice;
        const v = m.voice === true ? 1 : Number(m.voice) || 0;
        let nv = Number.isInteger(v) && validCh(v) ? v : 0;
        if (nv > 0 && !canSee(me, nv)) { nv = 0; send(ws, { t: 'locked', id: v }); } // call com senha
        me.voice = nv;
        if (nv > 0) { const cc = calls.get(nv); if (cc) { cc.everJoined = true; cc.emptySince = null; } }
        if (me.voice !== oldV) {
          if (oldV > 0) broadcastCh(oldV, { t: 'sys', ch: oldV, text: me.name + ' saiu da call' });
          if (me.voice > 0) broadcastCh(me.voice, { t: 'sys', ch: me.voice, text: me.name + ' entrou na call' });
        }
        me.sharing = !!m.sharing && me.voice > 0; // so quem esta numa call pode transmitir a tela
        me.muted = !!m.muted && me.voice > 0;      // microfone mutado
        me.deaf = !!m.deaf && me.voice > 0;        // som desativado
        broadcast({ t: 'roster', peers: roster() });
        break;
      }
      case 'sig': {
        const target = clients.get(m.to);
        if (target && m.data && typeof m.data === 'object') {
          send(target.ws, { t: 'sig', from: id, data: m.data });
        }
        break;
      }
      case 'modmute': {
        if (!me.admin) return;
        const target = clients.get(m.to);
        if (target) send(target.ws, { t: 'modmute' });
        break;
      }
    }
  });

  ws.on('close', () => {
    if (!joined) return;
    const me = clients.get(id);
    clients.delete(id);
    broadcast({ t: 'roster', peers: roster() });
    if (me) broadcast({ t: 'sys', text: me.name + ' saiu da sala' });
    if (me && me.voice > 0) broadcastCh(me.voice, { t: 'sys', ch: me.voice, text: me.name + ' saiu da call' });
  });
  ws.on('error', () => {});
});

// ping periodico: derruba conexoes mortas e evita que a conexao fique ociosa
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

// ---------- diagnostico: o que aparece na aba Logs do Render ----------
// Um erro inesperado nao derruba mais o servidor: fica registrado e o servidor continua.
process.on('uncaughtException', (e) => console.error('[ERRO NAO TRATADO]', (e && e.stack) || e));
process.on('unhandledRejection', (e) => console.error('[PROMESSA REJEITADA]', (e && e.stack) || e));
// Se aparecer esta linha, foi o Render que desligou o servidor (deploy ou manutencao), nao um erro do app.
process.on('SIGTERM', () => {
  console.log('[SIGTERM] O Render pediu para desligar o servidor (atualizacao ou manutencao).');
  process.exit(0);
});
// A cada 5 minutos: memoria em uso (o plano gratis tem 512 MB; se passar disso o servidor e reiniciado)
setInterval(() => {
  const m = process.memoryUsage();
  console.log('[memoria] ' + Math.round(m.rss / 1048576) + ' MB em uso, ' + clients.size + ' pessoa(s) online');
}, 300000);

server.listen(PORT, () => console.log('Servidor ligado na porta ' + PORT));
