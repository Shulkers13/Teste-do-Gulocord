import { useMemo } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Member } from "./types";
import { ME } from "./data";
import { ADMIN_USER_ID, useAdmin } from "./admin";
import { useSettings } from "./settings";

const randomHex = (bytes: number) => {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
};

const COLORS = ["#5865f2", "#eb459e", "#23a55a", "#f0b232", "#ed4245", "#00b0f4", "#9b59b6"];

export interface AuthUser {
  id: string;
  name: string;
  color: string;
  avatar?: string | null;
  createdAt: number;
}

interface AuthState {
  users: AuthUser[];
  sessionUserId: string | null;
  /** Signs in with name and optional profile photo. Creates the account if the name is new. */
  enter: (name: string, avatar?: string | null) => string | null;
  /** Updates the profile photo of the currently signed-in account. */
  setAvatar: (avatar: string | null) => void;
  /** Signs the authenticated admin into the room with the reserved admin account. */
  enterAsAdmin: () => void;
  removeUser: (id: string) => void;
  logout: () => void;
}

export const useAuth = create<AuthState>()(
  persist(
    (set, get) => ({
      users: [],
      sessionUserId: null,

      enter: (name, avatar) => {
        const cleanName = name.trim();
        if (cleanName.length < 2) return "O nome precisa ter pelo menos 2 caracteres.";
        if (cleanName.toLowerCase() === "administrador") return "Este nome é reservado.";

        const existing = get().users.find(
          (u) => u.name.toLowerCase() === cleanName.toLowerCase()
        );

        if (existing) {
          if (existing.id === ADMIN_USER_ID) return "Este nome é reservado.";
          const nextAvatar = avatar !== undefined ? avatar : (existing.avatar ?? null);
          set((st) => ({
            users: st.users.map((u) =>
              u.id === existing.id ? { ...u, avatar: nextAvatar } : u
            ),
            sessionUserId: existing.id,
          }));
          useSettings.getState().update({ avatar: nextAvatar });
          return null;
        }

        const nextAvatar = avatar ?? null;
        const user: AuthUser = {
          id: `u-${randomHex(8)}`,
          name: cleanName,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          avatar: nextAvatar,
          createdAt: Date.now(),
        };
        set((st) => ({ users: [...st.users, user], sessionUserId: user.id }));
        useSettings.getState().update({ avatar: nextAvatar });
        return null;
      },

      setAvatar: (avatar) => {
        const sid = get().sessionUserId;
        if (sid) {
          set((st) => ({
            users: st.users.map((u) => (u.id === sid ? { ...u, avatar } : u)),
          }));
        }
        useSettings.getState().update({ avatar });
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

      logout: () => {
        set({ sessionUserId: null });
        useSettings.getState().update({ avatar: null });
      },
    }),
    {
      name: "discord-clone-auth",
      storage: createJSONStorage(() => localStorage),
    }
  )
);

// The admin flag lives only in memory, so a saved admin session must not survive a reload.
if (useAuth.getState().sessionUserId === ADMIN_USER_ID) {
  useAuth.setState({ sessionUserId: null });
  useSettings.getState().update({ avatar: null });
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
