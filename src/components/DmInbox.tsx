import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MessageSquarePlus, MessagesSquare, Search, X } from "lucide-react";
import { useStore, type DmSummary } from "../store";
import { useAllAccounts, useRoster } from "../hooks";
import { refreshDmList } from "../realtime";
import { clockTime } from "../utils/format";
import type { Member } from "../types";
import Avatar from "./Avatar";

/** "14:32" today, "Ontem", or "12/03" for older messages. */
function shortWhen(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return clockTime(ts);
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Ontem";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

/** List of private conversations, opened from the sidebar or the chat header. */
export default function DmInbox() {
  const open = useStore((s) => s.dmInboxOpen);
  const setOpen = useStore((s) => s.setDmInboxOpen);
  if (!open) return null;
  return createPortal(<InboxBody onClose={() => setOpen(false)} />, document.body);
}

function InboxBody({ onClose }: { onClose: () => void }) {
  const dmIndex = useStore((s) => s.dmIndex);
  const openDm = useStore((s) => s.openDm);
  const serverOnline = useStore((s) => s.serverOnline);
  const { byId } = useRoster();
  const { allAccounts, accountById } = useAllAccounts();
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    refreshDmList();
    searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const q = query.trim().toLowerCase();
  const conversations = useMemo(
    () =>
      Object.values(dmIndex)
        .filter((c) => !q || c.peerName.toLowerCase().includes(q))
        .sort((a, b) => b.lastTs - a.lastTs),
    [dmIndex, q]
  );
  const withConversation = new Set(conversations.map((c) => c.peerId));
  const remainingAccounts = useMemo(
    () =>
      allAccounts.filter(
        (m) => !withConversation.has(m.id) && (!q || m.name.toLowerCase().includes(q))
      ),
    [allAccounts, withConversation, q]
  );
  const onlineOthers = remainingAccounts.filter((m) => m.status === "online");
  const offlineAccounts = remainingAccounts.filter((m) => m.status !== "online");
  const totalUnread = Object.values(dmIndex).reduce((n, c) => n + c.unread, 0);

  const memberFor = (c: DmSummary): Member =>
    byId.get(c.peerId) ??
    accountById.get(c.peerId) ?? {
      id: c.peerId,
      name: c.peerName,
      color: c.peerColor,
      avatar: c.peerAvatar,
      status: "offline",
    };

  return (
    <div
      className="fade-in fixed inset-0 z-[74] flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label="Mensagens diretas"
        className="pop-in flex h-[min(600px,90vh)] w-full max-w-[460px] flex-col overflow-hidden rounded-lg bg-chat shadow-2xl"
      >
        <header className="flex shrink-0 items-center gap-2 border-b border-rail px-4 py-3">
          <MessagesSquare size={20} className="text-muted" />
          <h2 className="flex-1 font-display text-[17px] font-bold text-dtext">
            Mensagens diretas
            {totalUnread > 0 && (
              <span className="ml-2 rounded-full bg-dnd px-2 py-0.5 align-middle text-[11px] font-bold text-white">
                {totalUnread}
              </span>
            )}
          </h2>
          <button
            onClick={onClose}
            aria-label="Fechar mensagens diretas"
            className="rounded p-1.5 text-muted transition-colors hover:bg-hover hover:text-dtext"
          >
            <X size={19} />
          </button>
        </header>

        <div className="shrink-0 px-4 pt-3">
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar pessoa"
              aria-label="Buscar pessoa"
              className="w-full rounded-md bg-rail py-2 pl-9 pr-3 text-[14px] text-dtext placeholder-faint outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3 pt-2">
          {conversations.length > 0 && (
            <h3 className="px-2 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-faint">
              Conversas
            </h3>
          )}
          {conversations.map((c) => {
            const member = memberFor(c);
            const online = byId.has(c.peerId);
            const unread = c.unread > 0;
            return (
              <button
                key={c.channel}
                onClick={() => openDm(c.peerId)}
                className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-hover"
              >
                <div className="relative shrink-0">
                  <Avatar member={member} size={40} />
                  <span
                    className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-chat ${
                      online ? "bg-online" : "bg-faint"
                    }`}
                    aria-label={online ? "Online" : "Offline"}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className={`min-w-0 flex-1 truncate text-[15px] ${unread ? "font-bold text-dtext" : "font-semibold text-[#dbdee1]"}`}>
                      {c.peerName}
                    </span>
                    <span className={`shrink-0 text-[11px] ${unread ? "font-semibold text-dtext" : "text-faint"}`}>
                      {shortWhen(c.lastTs)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`min-w-0 flex-1 truncate text-[13px] ${unread ? "text-dtext" : "text-muted"}`}>
                      {c.lastFromMe ? "Você: " : ""}
                      {c.lastText || "…"}
                    </span>
                    {unread && (
                      <span
                        className="shrink-0 rounded-full bg-dnd px-1.5 text-[11px] font-bold leading-[18px] text-white"
                        aria-label={`${c.unread} não lidas`}
                      >
                        {c.unread > 99 ? "99+" : c.unread}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}

          {onlineOthers.length > 0 && (
            <h3 className="px-2 pb-1 pt-4 text-[11px] font-bold uppercase tracking-wide text-faint">
              Online agora · {onlineOthers.length}
            </h3>
          )}
          {onlineOthers.map((m) => (
            <button
              key={m.id}
              onClick={() => openDm(m.id)}
              className="group flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-hover"
            >
              <div className="relative shrink-0">
                <Avatar member={m} size={36} />
                <span
                  className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-chat bg-online"
                  aria-label="Online"
                />
              </div>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-[#dbdee1]">{m.name}</span>
                <span className="block text-[11px] text-online">Online</span>
              </div>
              <MessageSquarePlus size={17} className="shrink-0 text-faint group-hover:text-dtext" />
            </button>
          ))}

          {offlineAccounts.length > 0 && (
            <h3 className="px-2 pb-1 pt-4 text-[11px] font-bold uppercase tracking-wide text-faint">
              Contas que já entraram · {offlineAccounts.length}
            </h3>
          )}
          {offlineAccounts.map((m) => (
            <button
              key={m.id}
              onClick={() => openDm(m.id)}
              className="group flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-hover"
            >
              <div className="relative shrink-0">
                <Avatar member={m} size={36} />
                <span
                  className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-chat bg-faint"
                  aria-label="Offline"
                />
              </div>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-[#dbdee1]">{m.name}</span>
                <span className="block text-[11px] text-faint">Offline</span>
              </div>
              <MessageSquarePlus size={17} className="shrink-0 text-faint group-hover:text-dtext" />
            </button>
          ))}

          {conversations.length === 0 && onlineOthers.length === 0 && offlineAccounts.length === 0 && (
            <div className="flex flex-col items-center px-6 py-12 text-center">
              <MessagesSquare size={36} className="text-faint" />
              <p className="mt-3 text-[14px] font-semibold text-dtext">
                {q ? "Ninguém encontrado" : "Nenhuma outra conta ainda"}
              </p>
              <p className="mt-1 text-[13px] text-muted">
                {q
                  ? "Tente outro nome."
                  : serverOnline
                    ? "Assim que outras contas entrarem no GuloCord, todas aparecem aqui para mandar mensagem."
                    : "Todas as contas que fizerem login aparecem aqui para você mandar mensagem direta."}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
