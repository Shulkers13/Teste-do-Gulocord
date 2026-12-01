import { useEffect, useRef } from "react";

const GROUPS: { label: string; emojis: string[] }[] = [
  { label: "Frequentes", emojis: ["😂", "❤️", "🔥", "👍", "😍", "🎉", "🙏", "💯", "😅", "👀", "🚀", "😭"] },
  { label: "Carinhas", emojis: ["😀", "😎", "🤔", "🤯", "😴", "🥳", "😤", "🤝", "💀", "🙃", "😇", "🤓"] },
  { label: "Gestos", emojis: ["👏", "🙌", "💪", "👋", "✌️", "🤙", "👌", "🫡", "🤞", "👊", "🫶", "☝️"] },
  { label: "Coisas", emojis: ["☕", "🎮", "🎨", "💻", "🐛", "⚡", "🎯", "🍅", "🎧", "📌", "✅", "🏆"] },
];

export default function EmojiPicker({
  onPick,
  onClose,
  compact = false,
}: {
  onPick: (emoji: string) => void;
  onClose: () => void;
  compact?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);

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

  const groups = compact ? GROUPS.slice(0, 2) : GROUPS;

  return (
    <div
      ref={ref}
      className="pop-in absolute bottom-full right-0 z-50 mb-2 w-72 rounded-lg border border-rail bg-side p-2 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
    >
      <div className="max-h-56 overflow-y-auto pr-1">
        {groups.map((g) => (
          <div key={g.label} className="mb-1">
            <p className="px-1 py-1 text-[11px] font-bold uppercase tracking-wide text-faint">
              {g.label}
            </p>
            <div className="grid grid-cols-8 gap-0.5">
              {g.emojis.map((e) => (
                <button
                  key={e}
                  onClick={() => onPick(e)}
                  className="flex h-8 w-8 items-center justify-center rounded text-xl transition-transform hover:scale-125 hover:bg-hover"
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
