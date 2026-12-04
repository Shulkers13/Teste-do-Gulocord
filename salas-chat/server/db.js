import pg from "pg";

const { Pool } = pg;

const DATABASE_URL = process.env.DATABASE_URL?.trim();
/** Starts as true only when a connection string exists; falls back to memory on failure. */
export let persistent = Boolean(DATABASE_URL);

export const isPersistent = () => persistent;

/** Called when the Neon connection cannot be established, so the API still boots. */
export function useMemory(reason) {
  if (persistent) {
    console.error(`[db] Neon indisponível (${reason}). Rodando em memória até o próximo deploy.`);
  }
  persistent = false;
}

const pool = persistent
  ? new Pool({
      connectionString: DATABASE_URL,
      ssl: /localhost|127\.0\.0\.1/.test(DATABASE_URL)
        ? false
        : { rejectUnauthorized: false },
      max: 5,
    })
  : null;

/* --------------------------- in-memory fallback --------------------------- */
const mem = { users: [], messages: [], sessions: new Map() };
let seq = 0;
const newId = () => `local-${Date.now().toString(36)}-${seq++}`;

const colorFor = (name) => {
  const colors = ["#5865f2", "#eb459e", "#23a55a", "#f0b232", "#ed4245", "#00b0f4", "#9b59b6"];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return colors[h % colors.length];
};

export async function initDb() {
  if (!persistent) {
    console.warn("[db] DATABASE_URL ausente: usando armazenamento em memória (some ao reiniciar).");
    return;
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS gc_users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      name_key text NOT NULL UNIQUE,
      color text NOT NULL DEFAULT '#5865f2',
      avatar text,
      is_admin boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS gc_messages (
      id text PRIMARY KEY,
      channel text NOT NULL DEFAULT 'geral',
      author_id uuid REFERENCES gc_users(id) ON DELETE SET NULL,
      author_name text NOT NULL,
      author_color text NOT NULL DEFAULT '#5865f2',
      author_avatar text,
      content text NOT NULL DEFAULT '',
      attachment jsonb,
      reactions jsonb NOT NULL DEFAULT '{}'::jsonb,
      kind text NOT NULL DEFAULT 'text',
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS gc_messages_channel_created_idx
      ON gc_messages (channel, created_at DESC);
    -- Migração para bancos já criados antes dos marcadores de entrada/saída.
    ALTER TABLE gc_messages ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'text';

    -- Senha do perfil (hash scrypt + salt). Contas antigas ficam NULL até definirem.
    ALTER TABLE gc_users ADD COLUMN IF NOT EXISTS password_hash text;
    ALTER TABLE gc_users ADD COLUMN IF NOT EXISTS password_salt text;

    -- Sessões de login: guardamos só o hash do token.
    CREATE TABLE IF NOT EXISTS gc_sessions (
      token_hash text PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES gc_users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS gc_sessions_user_idx ON gc_sessions (user_id);
  `);
  console.log("[db] Conectado ao Neon/Postgres.");
}

/** Closes the Neon pool during a Render SIGTERM shutdown. */
export async function closeDb() {
  if (pool) await pool.end();
}

export async function upsertUser({ name, avatar, isAdmin = false }) {
  const clean = String(name ?? "").trim().slice(0, 32);
  if (clean.length < 2) throw new Error("O nome precisa ter pelo menos 2 caracteres.");
  const key = clean.toLowerCase();
  const color = colorFor(clean);
  const picture = typeof avatar === "string" ? avatar : null;

  if (!persistent) {
    let user = mem.users.find((u) => u.name_key === key);
    if (!user) {
      user = { id: newId(), name: clean, name_key: key, color, avatar: picture, is_admin: isAdmin, created_at: new Date().toISOString() };
      mem.users.push(user);
    } else {
      user.avatar = picture ?? user.avatar;
      user.is_admin = user.is_admin || isAdmin;
    }
    return user;
  }

  const { rows } = await pool.query(
    `INSERT INTO gc_users (name, name_key, color, avatar, is_admin)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (name_key) DO UPDATE
       SET avatar = COALESCE(EXCLUDED.avatar, gc_users.avatar),
           is_admin = gc_users.is_admin OR EXCLUDED.is_admin
     RETURNING *`,
    [clean, key, color, picture, isAdmin]
  );
  return rows[0];
}

export async function getUserById(id) {
  if (!persistent) return mem.users.find((u) => u.id === id) ?? null;
  const { rows } = await pool.query("SELECT * FROM gc_users WHERE id::text = $1", [String(id)]);
  return rows[0] ?? null;
}

/* ------------------------------ password auth ----------------------------- */
export async function getUserByName(name) {
  const key = String(name ?? "").trim().toLowerCase();
  if (!persistent) return mem.users.find((u) => u.name_key === key) ?? null;
  const { rows } = await pool.query("SELECT * FROM gc_users WHERE name_key = $1", [key]);
  return rows[0] ?? null;
}

/** Creates a regular (non-admin) account already protected by a password. */
export async function createUserWithPassword({ name, avatar, passwordHash, passwordSalt }) {
  const clean = String(name ?? "").trim().slice(0, 32);
  const key = clean.toLowerCase();
  const picture = typeof avatar === "string" ? avatar : null;
  if (!persistent) {
    if (mem.users.some((u) => u.name_key === key)) throw new Error("NAME_TAKEN");
    const user = {
      id: newId(),
      name: clean,
      name_key: key,
      color: colorFor(clean),
      avatar: picture,
      is_admin: false,
      password_hash: passwordHash,
      password_salt: passwordSalt,
      created_at: new Date().toISOString(),
    };
    mem.users.push(user);
    return user;
  }
  const { rows } = await pool.query(
    `INSERT INTO gc_users (name, name_key, color, avatar, password_hash, password_salt)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (name_key) DO NOTHING
     RETURNING *`,
    [clean, key, colorFor(clean), picture, passwordHash, passwordSalt]
  );
  if (!rows[0]) throw new Error("NAME_TAKEN");
  return rows[0];
}

export async function setUserPassword(id, passwordHash, passwordSalt) {
  if (!persistent) {
    const u = mem.users.find((x) => x.id === id);
    if (u) Object.assign(u, { password_hash: passwordHash, password_salt: passwordSalt });
    return;
  }
  await pool.query("UPDATE gc_users SET password_hash = $1, password_salt = $2 WHERE id::text = $3", [
    passwordHash,
    passwordSalt,
    String(id),
  ]);
}

export async function setUserAvatar(id, avatar) {
  const picture = typeof avatar === "string" ? avatar : null;
  if (!persistent) {
    const u = mem.users.find((x) => x.id === id);
    if (u) u.avatar = picture;
    return;
  }
  await pool.query("UPDATE gc_users SET avatar = $1 WHERE id::text = $2", [picture, String(id)]);
}

/* -------------------------------- sessions -------------------------------- */
const SESSION_DAYS = 90;

export async function createSession(tokenHash, userId) {
  if (!persistent) {
    mem.sessions.set(tokenHash, { userId, createdAt: Date.now() });
    return;
  }
  await pool.query("INSERT INTO gc_sessions (token_hash, user_id) VALUES ($1, $2::uuid)", [tokenHash, userId]);
}

export async function getSessionUser(tokenHash) {
  if (!persistent) {
    const s = mem.sessions.get(tokenHash);
    if (!s || Date.now() - s.createdAt > SESSION_DAYS * 86_400_000) return null;
    return mem.users.find((u) => u.id === s.userId) ?? null;
  }
  const { rows } = await pool.query(
    `SELECT u.* FROM gc_sessions s JOIN gc_users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.created_at > now() - ($2 || ' days')::interval`,
    [tokenHash, String(SESSION_DAYS)]
  );
  return rows[0] ?? null;
}

export async function deleteSession(tokenHash) {
  if (!persistent) {
    mem.sessions.delete(tokenHash);
    return;
  }
  await pool.query("DELETE FROM gc_sessions WHERE token_hash = $1", [tokenHash]);
}

/** Signs the user out everywhere except (optionally) the current session. */
export async function deleteUserSessions(userId, exceptHash = null) {
  if (!persistent) {
    for (const [hash, s] of mem.sessions) {
      if (s.userId === userId && hash !== exceptHash) mem.sessions.delete(hash);
    }
    return;
  }
  await pool.query("DELETE FROM gc_sessions WHERE user_id::text = $1 AND token_hash IS DISTINCT FROM $2", [
    String(userId),
    exceptHash,
  ]);
}

/** Never send password data to clients (admin listing included). */
export const publicUser = (u) =>
  u && {
    id: u.id,
    name: u.name,
    color: u.color,
    avatar: u.avatar ?? null,
    is_admin: !!u.is_admin,
    created_at: u.created_at,
    protected: !!u.password_hash,
  };

export async function listUsers() {
  if (!persistent) {
    return [...mem.users].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).map(publicUser);
  }
  const { rows } = await pool.query("SELECT * FROM gc_users ORDER BY created_at DESC LIMIT 500");
  return rows.map(publicUser);
}

export async function deleteUser(id) {
  if (!persistent) {
    mem.users = mem.users.filter((u) => u.id !== id);
    for (const [hash, s] of mem.sessions) if (s.userId === id) mem.sessions.delete(hash);
    return;
  }
  await pool.query("DELETE FROM gc_users WHERE id::text = $1 AND is_admin = false", [String(id)]);
}

/* --------------------------------- messages ------------------------------- */
const mapMessage = (m) => ({
  id: m.id,
  channel: m.channel,
  authorId: m.author_id,
  authorName: m.author_name,
  authorColor: m.author_color,
  authorAvatar: m.author_avatar,
  content: m.content,
  attachment: m.attachment,
  reactions: m.reactions ?? {},
  kind: m.kind ?? "text",
  ts: new Date(m.created_at).getTime(),
});

export async function listMessages(channel = "geral", limit = 200) {
  if (!persistent) {
    return mem.messages
      .filter((m) => m.channel === channel)
      .slice(-limit)
      .map((m) => mapMessage(m));
  }
  const { rows } = await pool.query(
    "SELECT * FROM gc_messages WHERE channel = $1 ORDER BY created_at DESC LIMIT $2",
    [channel, limit]
  );
  return rows.reverse().map((m) => mapMessage(m));
}

export async function insertMessage({ id, channel = "geral", user, content, attachment, kind = "text" }) {
  const text = String(content ?? "").slice(0, 4000);
  if (!text && !attachment) throw new Error("Mensagem vazia.");
  const row = {
    id,
    channel,
    author_id: user?.id ?? null,
    author_name: user?.name ?? "Sala",
    author_color: user?.color ?? "#949ba4",
    author_avatar: user?.avatar ?? null,
    content: text,
    attachment: attachment ?? null,
    reactions: {},
    kind,
    created_at: new Date().toISOString(),
  };

  if (!persistent) {
    mem.messages.push(row);
    if (mem.messages.length > 2000) mem.messages.splice(0, mem.messages.length - 2000);
    return mapMessage(row);
  }

  const { rows } = await pool.query(
    `INSERT INTO gc_messages (id, channel, author_id, author_name, author_color, author_avatar, content, attachment, kind)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [row.id, row.channel, row.author_id, row.author_name, row.author_color, row.author_avatar, row.content, row.attachment, row.kind]
  );
  return { ...mapMessage(rows[0]), createdAt: rows[0].created_at };
}

/** Short text shown in the DM inbox for a message. */
const previewOf = (m) => {
  const text = String(m.content ?? "").trim();
  if (text) return text.slice(0, 140);
  const att = m.attachment;
  if (att?.kind === "audio") return `🎤 Mensagem de voz`;
  if (att) return `📎 ${att.name ?? "arquivo"}`;
  return "";
};

/**
 * Lists every private conversation of `uid` with its last message and the number
 * of messages received after `lastRead[channel]` (ms timestamp kept by the client).
 */
export async function listDmConversations(uid, lastRead = {}) {
  const peerOf = (channel) => channel.slice(3).split(":").find((p) => p !== uid) ?? null;
  const since = (channel) => Number(lastRead?.[channel]) || 0;

  if (!persistent) {
    const latest = new Map();
    const unread = new Map();
    for (const m of mem.messages) {
      if (!m.channel?.startsWith("dm:") || !m.channel.slice(3).split(":").includes(uid)) continue;
      latest.set(m.channel, m);
      if (m.author_id !== uid && new Date(m.created_at).getTime() > since(m.channel)) {
        unread.set(m.channel, (unread.get(m.channel) ?? 0) + 1);
      }
    }
    return [...latest.entries()].map(([channel, m]) => {
      const peerId = peerOf(channel);
      const peer = mem.users.find((u) => u.id === peerId);
      return {
        channel,
        peerId,
        peerName: peer?.name ?? "Usuário",
        peerColor: peer?.color ?? "#5865f2",
        peerAvatar: peer?.avatar ?? null,
        lastText: previewOf(m),
        lastTs: new Date(m.created_at).getTime(),
        lastFromMe: m.author_id === uid,
        unread: unread.get(channel) ?? 0,
      };
    });
  }

  const { rows } = await pool.query(
    `SELECT DISTINCT ON (channel) channel, content, attachment, author_id, created_at
       FROM gc_messages
      WHERE channel LIKE 'dm:%' AND (channel LIKE $1 OR channel LIKE $2)
      ORDER BY channel, created_at DESC`,
    [`dm:${uid}:%`, `dm:%:${uid}`]
  );
  if (!rows.length) return [];

  const channels = rows.map((r) => r.channel);
  const peerIds = [...new Set(channels.map(peerOf).filter(Boolean))];
  const [{ rows: peers }, { rows: counts }] = await Promise.all([
    pool.query("SELECT id, name, color, avatar FROM gc_users WHERE id::text = ANY($1::text[])", [peerIds]),
    pool.query(
      `SELECT m.channel, COUNT(*)::int AS unread
         FROM gc_messages m
         JOIN (SELECT unnest($1::text[]) AS channel, unnest($2::float8[]) AS since) r
           ON r.channel = m.channel
        WHERE m.author_id IS DISTINCT FROM $3::uuid
          AND m.created_at > to_timestamp(r.since / 1000.0)
        GROUP BY m.channel`,
      [channels, channels.map(since), uid]
    ),
  ]);
  const peerById = new Map(peers.map((p) => [String(p.id), p]));
  const unreadBy = new Map(counts.map((c) => [c.channel, c.unread]));

  return rows.map((r) => {
    const peerId = peerOf(r.channel);
    const peer = peerById.get(peerId);
    return {
      channel: r.channel,
      peerId,
      peerName: peer?.name ?? "Usuário",
      peerColor: peer?.color ?? "#5865f2",
      peerAvatar: peer?.avatar ?? null,
      lastText: previewOf(r),
      lastTs: new Date(r.created_at).getTime(),
      lastFromMe: String(r.author_id) === uid,
      unread: unreadBy.get(r.channel) ?? 0,
    };
  });
}

export async function getMessageById(messageId) {
  if (!persistent) {
    const m = mem.messages.find((x) => x.id === messageId);
    return m ? { id: m.id, channel: m.channel, authorId: m.author_id, kind: m.kind ?? "text" } : null;
  }
  const { rows } = await pool.query(
    "SELECT id, channel, author_id, kind FROM gc_messages WHERE id = $1",
    [messageId]
  );
  const m = rows[0];
  return m ? { id: m.id, channel: m.channel, authorId: m.author_id, kind: m.kind ?? "text" } : null;
}

export async function deleteMessageById(messageId) {
  if (!persistent) {
    const index = mem.messages.findIndex((x) => x.id === messageId);
    if (index === -1) return false;
    mem.messages.splice(index, 1);
    return true;
  }
  const { rowCount } = await pool.query("DELETE FROM gc_messages WHERE id = $1", [messageId]);
  return rowCount > 0;
}

export async function toggleReaction(messageId, uid, emoji) {
  const clean = String(emoji).slice(0, 8);
  if (!persistent) {
    const m = mem.messages.find((x) => x.id === messageId);
    if (!m) return null;
    const users = new Set(m.reactions?.[clean] ?? []);
    users.has(uid) ? users.delete(uid) : users.add(uid);
    m.reactions = { ...(m.reactions ?? {}), [clean]: [...users] };
    if (!users.size) delete m.reactions[clean];
    return m.reactions;
  }
  const { rows } = await pool.query("SELECT reactions FROM gc_messages WHERE id = $1", [messageId]);
  if (!rows.length) return null;
  const reactions = rows[0].reactions ?? {};
  const users = new Set(reactions[clean] ?? []);
  users.has(uid) ? users.delete(uid) : users.add(uid);
  const next = { ...reactions, [clean]: [...users] };
  if (!users.size) delete next[clean];
  await pool.query("UPDATE gc_messages SET reactions = $1 WHERE id = $2", [next, messageId]);
  return next;
}
