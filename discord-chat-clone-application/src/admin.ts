import { create } from "zustand";

/**
 * Admin UI state. Authentication itself happens on the server
 * (ADMIN_PASSWORD env, default "EU!") — this store only tracks the flag.
 */
interface AdminState {
  authenticated: boolean;
  view: "panel" | "room";
  login: (password: string) => void;
  logout: () => void;
  setView: (view: "panel" | "room") => void;
}

export const useAdmin = create<AdminState>((set) => ({
  authenticated: false,
  view: "panel",
  login: () => set({ authenticated: true, view: "panel" }),
  logout: () => set({ authenticated: false, view: "panel" }),
  setView: (view) => set({ view }),
}));
