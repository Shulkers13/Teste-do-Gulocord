import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import {
  createSession,
  createUserWithPassword,
  deleteSession,
  deleteUserSessions,
  getSessionUser,
  getUserByName,
  setUserAvatar,
  setUserPassword,
} from "./db.js";

const scrypt = promisify(scryptCb);

export const MIN_PASSWORD = 3;
export const MAX_PASSWORD = 128;
const MAX_AVATAR = 600_000; // ~450 KB de imagem em data URL (o cliente já reduz para 256px)

/* -------------------------------- hashing -------------------------------- */
export async function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  const key = await scrypt(String(password), salt, 64);
  return { hash: key.toString("hex"), salt };
}

async function verifyPassword(password, user) {
  if (!user?.password_hash || !user?.password_salt) return false;
  const { hash } = await hashPassword(password, user.password_salt);
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(user.password_hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Tokens are random; only their SHA-256 is stored, so a DB leak does not expose sessions. */
const tokenHashOf = (token) => createHash("sha256").update(String(token)).digest("hex");

async function issueSession(userId) {
  const token = randomBytes(32).toString("base64url");
  await createSession(tokenHashOf(token), userId);
  return token;
}

export async function userFromToken(token) {
  if (typeof token !== "string" || token.length < 20) return null;
  return getSessionUser(tokenHashOf(token));
}

/* ---------------------------- brute-force guard -------------------------- */
const failures = new Map(); // key -> { count, until }
const WINDOW_MS = 10 * 60_000;
const MAX_FAILS = 8;

function blockedFor(key) {
  const f = failures.get(key);
  if (!f) return 0;
  if (Date.now() > f.until) {
    failures.delete(key);
    return 0;
  }
  return f.count >= MAX_FAILS ? Math.ceil((f.until - Date.now()) / 60_000) : 0;
}

function registerFailure(key) {
  const f = failures.get(key);
  if (!f || Date.now() > f.until) failures.set(key, { count: 1, until: Date.now() + WINDOW_MS });
  else f.count += 1;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, f] of failures) if (now > f.until) failures.delete(k);
}, 60_000).unref();

/* --------------------------------- routes -------------------------------- */
const bearer = (req) => {
  const h = req.get("authorization") ?? "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : null;
};

const profileOf = (u) => ({ id: u.id, name: u.name, color: u.color, avatar: u.avatar ?? null });

function cleanAvatar(avatar) {
  if (avatar === undefined) return undefined;
  if (avatar === null) return null;
  if (typeof avatar !== "string" || !avatar.startsWith("data:image/") || avatar.length > MAX_AVATAR) {
    return undefined;
  }
  return avatar;
}

/**
 * Registers /api/auth/* routes.
 * - login: creates the profile on first use, otherwise requires the password.
 * - password: change password (signs out other devices).
 * - logout: ends the current session.
 */
export function registerAuthRoutes(app, { onPasswordChanged } = {}) {
  app.post("/api/auth/login", async (req, res) => {
    try {
      const name = String(req.body?.name ?? "").trim().slice(0, 32);
      const password = String(req.body?.password ?? "");
      const avatar = cleanAvatar(req.body?.avatar);

      if (name.length < 2) return res.status(400).json({ error: "O nome precisa ter pelo menos 2 caracteres." });
      if (password.length < MIN_PASSWORD) {
        return res.status(400).json({ error: `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.` });
      }
      if (password.length > MAX_PASSWORD) return res.status(400).json({ error: "Senha longa demais." });
      if (name.toLowerCase() === "administrador") return res.status(403).json({ error: "Este nome é reservado." });

      const guardKey = `${req.ip}|${name.toLowerCase()}`;
      const wait = blockedFor(guardKey);
      if (wait) {
        return res.status(429).json({ error: `Muitas tentativas. Tente de novo em ${wait} min.` });
      }

      let user = await getUserByName(name);
      let created = false;
      let claimed = false;

      if (!user) {
        const { hash, salt } = await hashPassword(password);
        try {
          user = await createUserWithPassword({ name, avatar: avatar ?? null, passwordHash: hash, passwordSalt: salt });
          created = true;
        } catch (err) {
          if (err.message !== "NAME_TAKEN") throw err;
          user = await getUserByName(name); // corrida: alguém criou no mesmo instante
        }
      }

      if (!created) {
        if (user.is_admin) return res.status(403).json({ error: "Este nome é reservado." });
        if (!user.password_hash) {
          // Perfil antigo, criado antes das senhas: a primeira senha usada passa a protegê-lo.
          const { hash, salt } = await hashPassword(password);
          await setUserPassword(user.id, hash, salt);
          claimed = true;
        } else if (!(await verifyPassword(password, user))) {
          registerFailure(guardKey);
          return res.status(401).json({ error: "Senha incorreta para este nome." });
        }
      }

      failures.delete(guardKey);
      if (avatar !== undefined && !created) {
        await setUserAvatar(user.id, avatar);
        user = { ...user, avatar };
      }
      const token = await issueSession(user.id);
      res.json({ ok: true, token, user: profileOf(user), created, claimed });
    } catch (err) {
      console.error("[auth] login:", err.message);
      res.status(500).json({ error: "Não foi possível entrar agora." });
    }
  });

  app.post("/api/auth/password", async (req, res) => {
    try {
      const token = bearer(req);
      const user = await userFromToken(token);
      if (!user) return res.status(401).json({ error: "Sessão expirada. Entre de novo." });
      const current = String(req.body?.current ?? "");
      const next = String(req.body?.next ?? "");
      if (next.length < MIN_PASSWORD) {
        return res.status(400).json({ error: `A nova senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.` });
      }
      if (next.length > MAX_PASSWORD) return res.status(400).json({ error: "Senha longa demais." });

      const guardKey = `${req.ip}|pw|${user.id}`;
      const wait = blockedFor(guardKey);
      if (wait) return res.status(429).json({ error: `Muitas tentativas. Tente de novo em ${wait} min.` });
      if (!(await verifyPassword(current, user))) {
        registerFailure(guardKey);
        return res.status(401).json({ error: "A senha atual está incorreta." });
      }
      failures.delete(guardKey);

      const { hash, salt } = await hashPassword(next);
      await setUserPassword(user.id, hash, salt);
      await deleteUserSessions(user.id, tokenHashOf(token));
      onPasswordChanged?.(user.id, token);
      res.json({ ok: true });
    } catch (err) {
      console.error("[auth] senha:", err.message);
      res.status(500).json({ error: "Não foi possível trocar a senha agora." });
    }
  });

  app.post("/api/auth/logout", async (req, res) => {
    const token = bearer(req);
    if (token) await deleteSession(tokenHashOf(token)).catch(() => {});
    res.json({ ok: true });
  });
}

export { tokenHashOf };
