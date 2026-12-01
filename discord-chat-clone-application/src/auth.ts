import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { api } from "./api";
import { useStore } from "./store";
import { useAdmin } from "./admin";
import type { Member } from "./types";
import { ME } from "./data";

/** Current account as a room member (id "me" identifies the local session). */
export function useMe(): Member {
  return useStore((s) => s.me) ?? ME;
}

export interface AuthUser {
  id: string;
  name: string;
  color: string;
  avatar?: string | null;
  isAdmin?: boolean;
  createdAt: number;
}

interface AuthState {
  token: string | null;
  users: AuthUser[]; // admin list (server-driven)
  booted: boolean;
  /** Connects (if needed) and signs in with name + password. Creates the account if new. */
  enter: (name: string, password: string, avatar?: string | null) => Promise<string | null>;
  /** Admin panel login with the admin password. */
  enterAdmin: (password: string) => Promise<string | null>;
  /** After admin login: enter the room as the reserved admin account. */
  enterRoomAsAdmin: () => Promise<string | null>;
  setAvatar: (avatar: string | null) => void;
  removeUser: (id: string) => Promise<void>;
  refreshUsers: () => Promise<void>;
  logout: () => void;
  /** Restores a saved token session on app start. */
  boot: () => Promise<void>;
}

export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      users: [],
      booted: false,

      boot: async () => {
        const token = get().token;
        if (!token) {
          set({ booted: true });
          return;
        }
        try {
          await api.connect();
          const h = await api.request({ t: "auth", token });
          useStore.getState().applyHello(h);
          useAdmin.setState({ authenticated: !!h.admin });
          set({ booted: true });
        } catch {
          set({ token: null, booted: true });
        }
        // Live admin user list
        api.on("admin_users", (m) => set({ users: m.users }));
      },

      enter: async (name, password, avatar) => {
        try {
          await api.connect();
          const h = await api.request({ t: "auth", name, password, avatar });
          useStore.getState().applyHello(h);
          useAdmin.setState({ authenticated: !!h.admin });
          set({ token: h.token, booted: true });
          return null;
        } catch (e) {
          return e instanceof Error ? e.message : "Falha no login.";
        }
      },

      enterAdmin: async (password) => {
        try {
          await api.connect();
          const h = await api.request({ t: "auth", adminPassword: password });
          useStore.getState().applyHello(h); // carrega canais/estado para o painel
          useAdmin.setState({ authenticated: true, view: "panel" });
          set({ booted: true, users: [] });
          return null;
        } catch (e) {
          return e instanceof Error ? e.message : "Senha de administrador incorreta.";
        }
      },

      enterRoomAsAdmin: async () => {
        try {
          const h = await api.request({ t: "auth", asAdmin: true });
          useStore.getState().applyHello(h);
          set({ token: h.token, booted: true });
          return null;
        } catch (e) {
          return e instanceof Error ? e.message : "Falha ao entrar como admin.";
        }
      },

      setAvatar: (avatar) => {
        api.send({ t: "profile", avatar });
      },

      removeUser: async (id) => {
        try {
          await api.request({ t: "admin", action: "del_user", id });
          set((st) => ({ users: st.users.filter((u) => u.id !== id) }));
        } catch (e) {
          console.error(e);
        }
      },

      refreshUsers: async () => {
        try {
          const r = await api.request({ t: "admin", action: "list" });
          set({ users: r.users ?? [] });
        } catch (e) {
          console.error(e);
        }
      },

      logout: () => {
        api.send({ t: "logout" });
        try {
          api.ws?.close();
        } catch {}
        set({ token: null, users: [] });
        useAdmin.setState({ authenticated: false, view: "panel" });
        useStore.getState().resetSession();
      },
    }),
    {
      name: "gulocord-auth",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ token: s.token }),
    }
  )
);
