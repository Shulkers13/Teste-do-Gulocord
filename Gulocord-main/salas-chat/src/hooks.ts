import { useCallback, useMemo, type MouseEvent } from "react";
import { useStore } from "./store";
import { useMe } from "./auth";
import type { Member, VoiceFlags } from "./types";

/** All room members, with the logged-in user resolved to their real name and color. */
export function useRoster() {
  const me = useMe();
  const members = useStore((s) => s.members);
  return useMemo(() => {
    const all: Member[] = members.map((m) => (m.id === "me" ? me : m));
    const byId = new Map(all.map((m) => [m.id, m] as const));
    return { all, byId };
  }, [members, me]);
}

/** Returns a function giving each person's effective mute/deafen state, including admin locks. */
export function useFlagsFor() {
  const flags = useStore((s) => s.flags);
  const micMuted = useStore((s) => s.micMuted);
  const deafened = useStore((s) => s.deafened);
  return useCallback(
    (id: string): VoiceFlags => {
      const server = flags[id] ?? {};
      const own = id === "me" ? { muted: micMuted, deafened } : server;
      return {
        muted: !!(own.muted || server.serverMuted || server.serverDeafened),
        deafened: !!(own.deafened || server.serverDeafened),
        serverMuted: !!server.serverMuted,
        serverDeafened: !!server.serverDeafened,
      };
    },
    [flags, micMuted, deafened]
  );
}

/** Builds click/right-click handlers that open the person menu at the pointer position. */
export function useMemberMenu() {
  const open = useStore((s) => s.openContextMenu);
  return useCallback(
    (id: string) => (e: MouseEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      let x = e.clientX;
      let y = e.clientY;
      // Keyboard-triggered menus (Shift+F10 / menu key) report no pointer position.
      if (x === 0 && y === 0) {
        const rect = e.currentTarget.getBoundingClientRect();
        x = rect.left + 12;
        y = rect.bottom;
      }
      open(id, x, y);
    },
    [open]
  );
}
