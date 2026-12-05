import { useEffect, useMemo, useRef, useState } from "react";
import { Link2, Search } from "lucide-react";
import { GIF_FILTERS, GIFS, gifFull, gifThumb } from "../data/gifs";

export interface GifPick {
  title: string;
  url: string;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export default function GifPicker({
  onPick,
  onClose,
}: {
  onPick: (gif: GifPick) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string>("all");
  const [custom, setCustom] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const list = useMemo(() => {
    const q = norm(query.trim());
    return GIFS.filter((g) => {
      if (tag !== "all" && !g.tags.includes(tag)) return false;
      if (!q) return true;
      return norm(g.title).includes(q) || g.tags.some((t) => norm(t).includes(q));
    });
  }, [query, tag]);

  const sendCustom = () => {
    const url = custom.trim();
    if (!/^https:\/\/.+\..+/.test(url)) {
      setCustomError("Cole um link https válido.");
      return;
    }
    if (!/\.(gif|webp|png|jpe?g)(\?|#|$)/i.test(url) && !/giphy\.com|tenor\.com|gifer\.com|imgur\.com/i.test(url)) {
      setCustomError("O link precisa ser de um GIF ou imagem (giphy, tenor...).");
      return;
    }
    setCustomError(null);
    onPick({ title: "GIF", url });
  };

  return (
    <div
      ref={ref}
      className="pop-in absolute bottom-full right-0 z-50 mb-2 flex max-h-96 w-80 flex-col rounded-lg border border-rail bg-side shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
    >
      <div className="flex items-center gap-2 border-b border-rail p-2">
        <Search size={16} className="ml-1 shrink-0 text-faint" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar GIFs"
          aria-label="Buscar GIFs"
          className="min-w-0 flex-1 bg-transparent text-[14px] text-dtext placeholder-faint outline-none"
        />
      </div>
      <div className="flex gap-1.5 overflow-x-auto border-b border-rail px-2 py-2">
        {GIF_FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setTag(f.id)}
            className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors ${
              tag === f.id ? "bg-accent text-white" : "bg-rail text-muted hover:text-dtext"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {list.length === 0 ? (
          <p className="px-2 py-8 text-center text-[13px] text-faint">
            Nenhum GIF encontrado. Tente outra palavra ou cole um link abaixo.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {list.map((g) => (
              <button
                key={g.id}
                onClick={() => onPick({ title: g.title, url: gifFull(g) })}
                title={g.title}
                className="group h-28 overflow-hidden rounded-md bg-rail transition-transform hover:scale-[1.03]"
              >
                <img
                  src={gifThumb(g)}
                  alt={g.title}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="border-t border-rail p-2">
        <div className="flex items-center gap-1.5">
          <Link2 size={15} className="ml-1 shrink-0 text-faint" />
          <input
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              setCustomError(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && sendCustom()}
            placeholder="Ou cole o link de um GIF"
            aria-label="Colar link de GIF"
            className="min-w-0 flex-1 rounded bg-rail px-2 py-1.5 text-[13px] text-dtext placeholder-faint outline-none focus:ring-1 focus:ring-accent"
          />
          <button
            onClick={sendCustom}
            className="shrink-0 rounded bg-accent px-2.5 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            Enviar
          </button>
        </div>
        {customError ? (
          <p className="px-1 pt-1 text-[12px] text-dnd">{customError}</p>
        ) : (
          <p className="px-1 pt-1.5 text-[11px] text-faint">GIFs via GIPHY</p>
        )}
      </div>
    </div>
  );
}
