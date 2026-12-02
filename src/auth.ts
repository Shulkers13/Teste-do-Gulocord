import { useMemo } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Member } from "./types";
import { ME } from "./data";
import { ADMIN_USER_ID, useAdmin } from "./admin";
import { useSettings } from "./settings";
import {
  autodetectServer,
  changePasswordServer,
  emitProfileUpdate,
  getServerUrl,
  loginServer,
  logoutServer,
} from "./net";

export const MIN_PASSWORD = 3;

const randomHex = (bytes: number) => {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
};

/** Local-mode only (no server): SHA-256 via Web Crypto, FNV-1a fallback outside secure contexts. */
async function hashLocal(text: string): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0") + text.length.toString(16);
}

const COLORS = ["#5865f2", "#eb459e", "#23a55a", "#f0b232", "#ed4245", "#00b0f4", "#9b59b6"];

export interface AuthUser {
  id: string;
  name: string;
  color: string;
  avatar?: string | null;
  createdAt: number;
  /** Account stored on the server (Neon). Its password lives only there. */
  server?: boolean;
  /** Session token returned by /api/auth/login. */
  token?: string;
  /** Local-mode password (salted SHA-256). */
  salt?: string;
  passwordHash?: string;
}

interface AuthState {
  users: AuthUser[];
  sessionUserId: string | null;
  /** Message shown on the login screen (e.g. "sessão expirada"). */
  notice: string | null;
  /** Logs in with name + password. A new name creates a protected profile. */
  enter: (name: string, password: string, avatar?: string | null) => Promise<string | null>;
  changePassword: (current: string, next: string) => Promise<string | null>;
  setAvatar: (avatar: string | null) => void;
  enterAsAdmin: () => void;
  removeUser: (id: string) => void;
  logout: (notice?: string) => void;
  setNotice: (notice: string | null) => void;
}

const validate = (name: string, password: string) => {
  if (name.length < 2) return "O nome precisa ter pelo menos 2 caracteres.";
  if (name.toLowerCase() === "administrador") return "Este nome é reservado.";
  if (password.length < MIN_PASSWORD) return `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`;
  return null;
};

export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      users: [],
      sessionUserId: null,
      notice: null,

      enter: async (name, password, avatar) => {
        const cleanName = name.trim();
        const invalid = validate(cleanName, password);
        if (invalid) return invalid;

        /* ----------------------- server account (Neon) ---------------------- */
        if (getServerUrl() || (await autodetectServer())) {
          try {
            const res = await loginServer(cleanName, password, avatar);
            const id = `s:${res.user.id}`;
            const record: AuthUser = {
              id,
              name: res.user.name,
              color: res.user.color,
              avatar: res.user.avatar,
              createdAt: get().users.find((u) => u.id === id)?.createdAt ?? Date.now(),
              server: true,
              token: res.token,
            };
            set((st) => ({
              users: [...st.users.filter((u) => u.id !== id), record],
              sessionUserId: id,
              notice: null,
            }));
            useSettings.getState().update({ avatar: res.user.avatar });
            return null;
          } catch (err) {
            return err instanceof Error ? err.message : "Não foi possível entrar agora.";
          }
        }

        /* ------------------------- local-only profile ----------------------- */
        const existing = get().users.find(
          (u) => !u.server && u.id !== ADMIN_USER_ID && u.name.toLowerCase() === cleanName.toLowerCase()
        );
        if (existing) {
          if (existing.passwordHash && existing.salt) {
            const hash = await hashLocal(existing.salt + password);
            if (hash !== existing.passwordHash) return "Senha incorreta para este nome.";
          }
          // Profiles created before passwords existed get protected on first login.
          const salt = existing.salt ?? randomHex(16);
          const passwordHash = existing.passwordHash ?? (await hashLocal(salt + password));
          const nextAvatar = avatar !== undefined ? avatar : (existing.avatar ?? null);
          set((st) => ({
            users: st.users.map((u) =>
              u.id === existing.id ? { ...u, salt, passwordHash, avatar: nextAvatar } : u
            ),
            sessionUserId: existing.id,
            notice: null,
          }));
          useSettings.getState().update({ avatar: nextAvatar });
          return null;
        }

        const salt = randomHex(16);
        const user: AuthUser = {
          id: `u-${randomHex(8)}`,
          name: cleanName,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          avatar: avatar ?? null,
          createdAt: Date.now(),
          salt,
          passwordHash: await hashLocal(salt + password),
        };
        set((st) => ({ users: [...st.users, user], sessionUserId: user.id, notice: null }));
        useSettings.getState().update({ avatar: avatar ?? null });
        return null;
      },

      changePassword: async (current, next) => {
        if (next.length < MIN_PASSWORD) return `A nova senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`;
        const me = get().users.find((u) => u.id === get().sessionUserId);
        if (!me || me.id === ADMIN_USER_ID) return "Entre com um perfil para trocar a senha.";

        if (me.server) {
          if (!me.token) return "Sessão expirada. Entre de novo.";
          try {
            await changePasswordServer(me.token, current, next);
            return null;
          } catch (err) {
            return err instanceof Error ? err.message : "Não foi possível trocar a senha.";
          }
        }

        if (me.passwordHash && me.salt) {
          const hash = await hashLocal(me.salt + current);
          if (hash !== me.passwordHash) return "A senha atual está incorreta.";
        }
        const salt = randomHex(16);
        const passwordHash = await hashLocal(salt + next);
        set((st) => ({ users: st.users.map((u) => (u.id === me.id ? { ...u, salt, passwordHash } : u)) }));
        return null;
      },

      setAvatar: (avatar) => {
        const sid = get().sessionUserId;
        if (sid) {
          set((st) => ({ users: st.users.map((u) => (u.id === sid ? { ...u, avatar } : u)) }));
        }
        useSettings.getState().update({ avatar });
        const me = get().users.find((u) => u.id === sid);
        // Server profiles keep the photo in the account so it follows you to any device.
        if (me?.server) void emitProfileUpdate(avatar);
      },

      removeUser: (id) => {
        if (!useAdmin.getState().authenticated || id === ADMIN_USER_ID) return;
        const wasActive = get().sessionUserId === id;
        set((st) => ({
          users: st.users.filter((u) => u.id !== id),
          sessionUserId: wasActive ? null : st.sessionUserId,
        }));
        if (wasActive) useSettings.getState().update({ avatar: null });
      },

      enterAsAdmin: () => {
        if (!useAdmin.getState().authenticated) return;
        let admin = get().users.find((u) => u.id === ADMIN_USER_ID);
        if (!admin) {
          admin = {
            id: ADMIN_USER_ID,
            name: "Administrador",
            color: "#ed4245",
            avatar: null,
            createdAt: Date.now(),
          };
          set((st) => ({ users: [...st.users, admin!] }));
        }
        set({ sessionUserId: ADMIN_USER_ID });
        useSettings.getState().update({ avatar: admin.avatar ?? null });
      },

      logout: (notice) => {
        const me = get().users.find((u) => u.id === get().sessionUserId);
        if (me?.token) logoutServer(me.token);
        set((st) => ({
          // The token is discarded: the next login creates a fresh session.
          users: st.users.map((u) => (u.id === me?.id ? { ...u, token: undefined } : u)),
          sessionUserId: null,
          notice: notice ?? null,
        }));
        useSettings.getState().update({ avatar: null });
      },

      setNotice: (notice) => set({ notice }),
    }),
    {
      name: "discord-clone-auth",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ users: s.users, sessionUserId: s.sessionUserId }),
    }
  )
);

// The admin flag lives only in memory, so a saved admin session must not survive a reload.
if (useAuth.getState().sessionUserId === ADMIN_USER_ID) {
  useAuth.setState({ sessionUserId: null });
  useSettings.getState().update({ avatar: null });
}

/** Session token of the signed-in server profile (undefined in local mode / admin). */
export function useSessionToken() {
  return useAuth((s) => s.users.find((u) => u.id === s.sessionUserId)?.token);
}

/* ------------------------- current user as Member ------------------------ */
/** Returns the logged-in user as a room member (id "me" identifies the local account). */
export function useMe(): Member {
  const user = useAuth((s) => s.users.find((u) => u.id === s.sessionUserId));
  const name = user?.name;
  const color = user?.color;
  const avatar = user?.avatar ?? null;
  return useMemo(
    () => ({ ...ME, name: name ?? ME.name, color: color ?? ME.color, avatar }),
    [name, color, avatar]
  );
}
