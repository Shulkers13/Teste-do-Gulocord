import { create } from "zustand";

// Demo-only access: a client-side password does not secure an admin panel in production.
export const ADMIN_PASSWORD = "EU!";

/** Fixed id of the account the admin uses inside the room. */
export const ADMIN_USER_ID = "admin";

interface AdminState {
  authenticated: boolean;
  /** Which screen the admin is looking at. */
  view: "panel" | "room";
  login: (password: string) => boolean;
  logout: () => void;
  setView: (view: "panel" | "room") => void;
}

export const useAdmin = create<AdminState>((set) => ({
  authenticated: false,
  view: "panel",
  login: (password) => {
    if (password !== ADMIN_PASSWORD) return false;
    set({ authenticated: true, view: "panel" });
    return true;
  },
  logout: () => set({ authenticated: false, view: "panel" }),
  setView: (view) => set({ view }),
}));
