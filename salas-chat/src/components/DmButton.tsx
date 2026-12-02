import { MessagesSquare } from "lucide-react";
import { useStore } from "../store";

/** Total of unread private messages, used by every DM entry point. */
export function useDmUnread() {
  return useStore((s) => Object.values(s.dmIndex).reduce((n, c) => n + c.unread, 0));
}

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      className="min-w-[18px] rounded-full bg-dnd px-1.5 text-center text-[11px] font-bold leading-[18px] text-white"
      aria-label={`${count} mensagens não lidas`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** Full-width row shown in the sidebar. */
export function DmSidebarButton() {
  const open = useStore((s) => s.setDmInboxOpen);
  const setDrawer = useStore((s) => s.setDrawer);
  const unread = useDmUnread();
  return (
    <button
      onClick={() => {
        setDrawer(false);
        open(true);
      }}
      className="mt-3 flex w-full items-center gap-2.5 rounded-md bg-rail px-3 py-2.5 text-left text-[14px] font-semibold text-dtext transition-colors hover:bg-hover"
    >
      <MessagesSquare size={18} className={unread > 0 ? "text-dnd" : "text-muted"} />
      <span className="flex-1">Mensagens diretas</span>
      <Badge count={unread} />
    </button>
  );
}

/** Compact icon button for the chat header. */
export function DmHeaderButton() {
  const open = useStore((s) => s.setDmInboxOpen);
  const unread = useDmUnread();
  return (
    <button
      onClick={() => open(true)}
      aria-label="Mensagens diretas"
      title="Mensagens diretas"
      className="relative flex items-center justify-center rounded-md bg-side px-2.5 py-1.5 text-dtext transition-colors hover:bg-hover"
    >
      <MessagesSquare size={17} />
      {unread > 0 && (
        <span className="absolute -right-1.5 -top-1.5">
          <Badge count={unread} />
        </span>
      )}
    </button>
  );
}
