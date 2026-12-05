import type { ReactNode } from "react";
import type { Status } from "../types";

const pad = (n: number) => String(n).padStart(2, "0");

export function clockTime(ts: number) {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** "Hoje às 14:32" | "Ontem às 09:10" | "18/02/2026 14:32" */
export function fullStamp(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const time = clockTime(ts);
  if (sameDay(d, now)) return `Hoje às ${time}`;
  if (sameDay(d, yest)) return `Ontem às ${time}`;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${time}`;
}

/** Date-divider label: "sexta-feira, 20 de fevereiro de 2026" */
export function dayLabel(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const long = d.toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  if (sameDay(d, now)) return long;
  if (sameDay(d, yest)) return `Ontem · ${long}`;
  const weekday = d.toLocaleDateString("pt-BR", { weekday: "long" });
  return `${weekday}, ${long}`;
}

export const STATUS_COLOR: Record<Status, string> = {
  online: "bg-online",
  idle: "bg-idle",
  dnd: "bg-dnd",
  offline: "bg-faint",
};

export const ROLE_COLOR: Record<string, string> = {
  admin: "#f23f43",
  mod: "#23a55a",
  member: "#f2f3f5",
};

/**
 * Renders message content with `inline code`, **bold** and @mentions styled.
 */
export function renderContent(text: string, mentionClass = "text-link"): ReactNode {
  const parts: ReactNode[] = [];
  const regex = /(`[^`]+`)|(\*\*[^*]+\*\*)|(@[\w.\-À-ú]+)|(https?:\/\/[^\s<]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("`")) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-rail px-1.5 py-0.5 font-mono text-[13px] text-[#e8912d]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith("**")) {
      parts.push(
        <strong key={key++} className="font-bold text-dtext">
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith("http")) {
      const clean = tok.replace(/[.,!?;:)\]}>]+$/, "");
      const trail = tok.slice(clean.length);
      parts.push(
        <a
          key={key++}
          href={clean}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-link hover:underline"
        >
          {clean}
        </a>
      );
      if (trail) parts.push(trail);
    } else {
      parts.push(
        <span
          key={key++}
          className={`rounded bg-blurple/25 px-0.5 font-semibold ${mentionClass} hover:bg-blurple/40 hover:text-white cursor-pointer`}
        >
          {tok}
        </span>
      );
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

let idSeq = 0;
export const uid = () => `m${Date.now().toString(36)}${(idSeq++).toString(36)}`;
