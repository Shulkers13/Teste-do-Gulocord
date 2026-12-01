import pg from "pg";

const { Pool } = pg;

const DATABASE_URL = process.env.DATABASE_URL?.trim();
export const persistent = Boolean(DATABASE_URL);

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
const mem = { users: [], messages: [] };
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
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS gc_messages_channel_created_idx
      ON gc_messages (channel, created_at DESC);
  `);
  console.log("[db] Conectado ao Neon/Postgres.");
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
  const { rows } = await pool.query("SELECT * FROM gc_users WHERE id = $1", [id]);
  return rows[0] ?? null;
}

export async function listUsers() {
  if (!persistent) return [...mem.users].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const { rows } = await pool.query("SELECT * FROM gc_users ORDER BY created_at DESC LIMIT 500");
  return rows;
}

export async function deleteUser(id) {
  if (!persistent) {
    mem.users = mem.users.filter((u) => u.id !== id);
    return;
  }
  await pool.query("DELETE FROM gc_users WHERE id = $1 AND is_admin = false", [id]);
}

/* --------------------------------- messages ------------------------------- */
const mapMessage = (m) => ({
  id: m.id,
  authorId: m.author_id,
  authorName: m.author_name,
  authorColor: m.author_color,
  authorAvatar: m.author_avatar,
  content: m.content,
  attachment: m.attachment,
  reactions: m.reactions ?? {},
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

export async function insertMessage({ id, channel = "geral", user, content, attachment }) {
  const text = String(content ?? "").slice(0, 4000);
  if (!text && !attachment) throw new Error("Mensagem vazia.");
  const row = {
    id,
    channel,
    author_id: user.id,
    author_name: user.name,
    author_color: user.color,
    author_avatar: user.avatar,
    content: text,
    attachment: attachment ?? null,
    reactions: {},
    created_at: new Date().toISOString(),
  };

  if (!persistent) {
    mem.messages.push(row);
    if (mem.messages.length > 2000) mem.messages.splice(0, mem.messages.length - 2000);
    return mapMessage(row);
  }

  const { rows } = await pool.query(
    `INSERT INTO gc_messages (id, channel, author_id, author_name, author_color, author_avatar, content, attachment)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [row.id, row.channel, row.author_id, row.author_name, row.author_color, row.author_avatar, row.content, row.attachment]
  );
  return { ...mapMessage(rows[0]), createdAt: rows[0].created_at };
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
