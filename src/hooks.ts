import { useCallback, useMemo, type MouseEvent } from "react";
import { useStore } from "./store";
import { useAuth, useMe } from "./auth";
import { useSettings } from "./settings";
import { useRtc } from "./rtc";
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

/**
 * Every account that has ever logged in (online members, server directory,
 * previously seen users, DM peers, and accounts saved in local auth),
 * excluding the currently signed-in account.
 */
export function useAllAccounts() {
  const { all: onlineMembers } = useRoster();
  const knownAccounts = useStore((s) => s.knownAccounts);
  const dmIndex = useStore((s) => s.dmIndex);
  const serverUid = useStore((s) => s.serverUid);
  const authUsers = useAuth((s) => s.users);
  const sessionUserId = useAuth((s) => s.sessionUserId);

  return useMemo(() => {
    const selfIds = new Set<string>(["me", "sistema"]);
    if (serverUid) selfIds.add(serverUid);
    if (sessionUserId) {
      selfIds.add(sessionUserId);
      if (sessionUserId.startsWith("s:")) selfIds.add(sessionUserId.slice(2));
    }

    const byId = new Map<string, Member>();
    const namesSeen = new Set<string>();

    const add = (m: Member) => {
      if (!m.id || selfIds.has(m.id) || m.isBot) return;
      if (byId.has(m.id)) return;
      byId.set(m.id, m);
      namesSeen.add(m.name.trim().toLowerCase());
    };

    // 1. Currently online members first.
    for (const m of onlineMembers) {
      add({ ...m, status: "online" });
    }

    // 2. Accounts seen from the server directory, presence or chat history.
    for (const acc of Object.values(knownAccounts)) {
      add({
        id: acc.id,
        name: acc.name,
        color: acc.color,
        avatar: acc.avatar ?? null,
        status: "offline",
      });
    }

    // 3. Peers from existing DM conversations.
    for (const c of Object.values(dmIndex)) {
      add({
        id: c.peerId,
        name: c.peerName,
        color: c.peerColor,
        avatar: c.peerAvatar ?? null,
        status: "offline",
      });
    }

    // 4. Every account that has logged in on this browser (local or server).
    for (const u of authUsers) {
      const canonicalId = u.server && u.id.startsWith("s:") ? u.id.slice(2) : u.id;
      if (selfIds.has(u.id) || selfIds.has(canonicalId)) continue;
      if (byId.has(canonicalId)) continue;
      const lower = u.name.trim().toLowerCase();
      // Avoid duplicating a server account already listed under its server uid.
      if (!u.server && namesSeen.has(lower)) continue;
      add({
        id: canonicalId,
        name: u.name,
        color: u.color,
        avatar: u.avatar ?? null,
        status: "offline",
      });
    }

    const allAccounts = [...byId.values()].sort((a, b) => {
      if (a.status !== b.status) return a.status === "online" ? -1 : 1;
      return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
    });

    return { allAccounts, accountById: byId };
  }, [onlineMembers, knownAccounts, dmIndex, serverUid, authUsers, sessionUserId]);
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

/**
 * Returns whether a person in a voice call is currently speaking.
 * Works for the local user (microphone analyser) and for remote WebRTC peers.
 */
export function useSpeaking() {
  const animatedSpeak = useSettings((s) => s.animatedSpeak);
  const micLevel = useStore((s) => s.micLevel);
  const connected = useStore((s) => s.connectedVoiceId);
  const remotes = useRtc((s) => s.remotes);
  const flagsFor = useFlagsFor();

  return useCallback(
    (id: string): boolean => {
      if (!animatedSpeak || !connected) return false;
      const f = flagsFor(id);
      if (f.muted || f.deafened) return false;
      if (id === "me") return micLevel > 0.04;
      return !!remotes[id]?.speaking;
    },
    [animatedSpeak, connected, flagsFor, micLevel, remotes]
  );
}
