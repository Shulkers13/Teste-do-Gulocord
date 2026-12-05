import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";

const GROUPS: { label: string; emojis: string[] }[] = [
  { label: "Frequentes", emojis: ["😂", "❤️", "🔥", "👍", "😍", "🎉", "🙏", "💯", "😅", "👀", "🚀", "😭"] },
  {
    label: "Carinhas",
    emojis: ["😀", "😃", "😄", "😁", "😆", "😉", "😊", "🙂", "🙃", "😋", "😎", "🤓", "🤔", "😐", "🙄", "😏", "😴", "🤯", "😱", "😳", "🥺", "😢", "😬", "🤐"],
  },
  {
    label: "Gestos",
    emojis: ["👏", "🙌", "💪", "👋", "✌️", "🤙", "👌", "🫡", "🤞", "👊", "🫶", "☝️", "👇", "🤝", "🫲", "🫱"],
  },
  { label: "Corações", emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💔", "💖", "💘", "💝"] },
  {
    label: "Animais",
    emojis: ["🐶", "🐱", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐨", "🦁", "🐸", "🐵", "🐔", "🐧", "🦄", "🐝"],
  },
  { label: "Comida", emojis: ["🍕", "🍔", "🍟", "🌮", "🍩", "🍪", "🎂", "🍫", "🍿", "☕", "🧋", "🍺"] },
  { label: "Diversão", emojis: ["⚽", "🏀", "🎮", "🎲", "🎯", "🎨", "🎭", "🎤", "🎧", "🏆", "🥁", "🎰"] },
  { label: "Objetos", emojis: ["💻", "📱", "💡", "🔑", "🎁", "📌", "📎", "🔒", "⏰", "💰", "🔋", "🧸"] },
  { label: "Símbolos", emojis: ["✅", "❌", "⚠️", "♻️", "⭐", "🌈", "💤", "💢", "❓", "❗", "💫", "✨"] },
];

const KEYWORDS: Record<string, string> = {
  "😂": "rir risada lol kkk haha engraçado feliz alegria",
  "❤️": "amor coracao vermelho love like",
  "🔥": "fogo fire top quente lit",
  "👍": "sim ok joinha like yes positivo",
  "😍": "apaixonado amor love coracao",
  "🎉": "festa parabens party comemorar",
  "🙏": "obrigado please orar gratidao",
  "💯": "cem 100 perfeito top",
  "😅": "nervoso ufa aliviado",
  "👀": "olhos olhar eye ver",
  "🚀": "foguete rock rapido",
  "😭": "chorar triste cry lagrimas",
  "😀": "sorriso feliz alegre grin",
  "😃": "sorriso feliz alegre",
  "😄": "sorriso feliz olhos",
  "😁": "sorriso dentes grin",
  "😆": "rir gargalhada lol",
  "😉": "piscar flerte wink",
  "😊": "timido feliz fofo",
  "🙂": "sorriso leve ok",
  "🙃": "invertido ironía sarcasmo",
  "😋": "gostoso lingua yum",
  "😎": "oculos cool descolado",
  "🤓": "nerd oculos inteligente",
  "🤔": "pensar duvida hmm think",
  "😐": "neutro serio",
  "🙄": "revirar olhos tedio",
  "😏": "ironia malicia smirk",
  "😴": "dormir sono sleep",
  "🤯": "explodiu mente shock wow",
  "😱": "medo susto scream",
  "😳": "envergonhado blush",
  "🥺": "pidao fofo please",
  "😢": "chorar triste lagrima",
  "😬": "sem graça grimace",
  "🤐": "boca fechada segredo zip",
  "👏": "palmas aplausos clap parabens",
  "🙌": "viva comemorar yay",
  "💪": "forca musculo forte",
  "👋": "oi tchau ola wave",
  "✌️": "paz vitoria peace",
  "🤙": "ligar hang loose alo",
  "👌": "ok perfeito",
  "🫡": "continencia respeito salute",
  "🤞": "dedos cruzados sorte torcer",
  "👊": "soco punho fist",
  "🫶": "coracao mao amor",
  "☝️": "cima apontar um",
  "👇": "baixo apontar",
  "🤝": "aperto maos acordo handshake",
  "🐶": "cachorro dog cao pet",
  "🐱": "gato cat pet",
  "🐰": "coelho bunny fofo",
  "🦊": "raposa fox",
  "🐼": "panda fofo",
  "🦁": "leao lion",
  "🐸": "sapo frog",
  "🐵": "macaco monkey",
  "🦄": "unicornio magico",
  "🍕": "pizza comida",
  "🍔": "hamburguer lanche burger",
  "🍟": "batata frita fries",
  "🍩": "donut doce",
  "🎂": "bolo aniversario parabens",
  "🍫": "chocolate doce",
  "🍿": "pipoca cinema popcorn",
  "☕": "cafe coffee",
  "🍺": "cerveja beer brindar",
  "⚽": "futebol bola soccer",
  "🎮": "videogame jogo game",
  "🎯": "alvo mira target",
  "🎨": "arte pintar paleta",
  "🎤": "microfone cantar karaoke",
  "🎧": "fone musica headphone",
  "🏆": "trofeu campeao win",
  "💻": "computador pc notebook",
  "📱": "celular telefone phone",
  "💡": "ideia lampada",
  "🎁": "presente gift",
  "⏰": "alarme hora relogio",
  "💰": "dinheiro money rico",
  "✅": "certo ok check verde",
  "❌": "errado x nao",
  "⚠️": "atencao alerta warning",
  "⭐": "estrela star favorito",
  "🌈": "arco-iris rainbow",
  "🎲": "dado sorte game",
  "💤": "dormir sono zzz",
  "❓": "duvida pergunta interrogacao",
  "❗": "atencao exclamacao importante",
};

const RECENT_KEY = "gulocord-recent-emojis";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

function loadRecent(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((e) => typeof e === "string").slice(0, 12) : [];
  } catch {
    return [];
  }
}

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
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>(() => (compact ? [] : loadRecent()));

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

  const pick = (emoji: string) => {
    if (!compact) {
      const next = [emoji, ...recent.filter((e) => e !== emoji)].slice(0, 12);
      setRecent(next);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
    }
    onPick(emoji);
  };

  const groups = useMemo(() => {
    const base = compact ? GROUPS.slice(0, 2) : GROUPS;
    const q = norm(query.trim());
    if (!q || compact) return base;
    const matched = base
      .map((g) => ({
        label: g.label,
        emojis: g.emojis.filter(
          (e) => KEYWORDS[e]?.includes(q) || norm(g.label).includes(q)
        ),
      }))
      .filter((g) => g.emojis.length > 0);
    return matched;
  }, [query, compact]);

  return (
    <div
      ref={ref}
      className="pop-in absolute bottom-full right-0 z-50 mb-2 flex max-h-80 w-72 flex-col rounded-lg border border-rail bg-side shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
    >
      {!compact && (
        <div className="flex items-center gap-2 border-b border-rail p-2">
          <Search size={15} className="ml-1 shrink-0 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar emoji"
            aria-label="Buscar emoji"
            className="min-w-0 flex-1 bg-transparent text-[14px] text-dtext placeholder-faint outline-none"
          />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {!compact && !query && recent.length > 0 && (
          <div className="mb-1">
            <p className="px-1 py-1 text-[11px] font-bold uppercase tracking-wide text-faint">
              Recentes
            </p>
            <div className="grid grid-cols-8 gap-0.5">
              {recent.map((e) => (
                <button
                  key={e}
                  onClick={() => pick(e)}
                  className="flex h-8 w-8 items-center justify-center rounded text-xl transition-transform hover:scale-125 hover:bg-hover"
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}
        {groups.length === 0 ? (
          <p className="px-2 py-6 text-center text-[13px] text-faint">Nenhum emoji encontrado.</p>
        ) : (
          groups.map((g) => (
            <div key={g.label} className="mb-1">
              <p className="px-1 py-1 text-[11px] font-bold uppercase tracking-wide text-faint">
                {g.label}
              </p>
              <div className="grid grid-cols-8 gap-0.5">
                {g.emojis.map((e) => (
                  <button
                    key={e}
                    onClick={() => pick(e)}
                    className="flex h-8 w-8 items-center justify-center rounded text-xl transition-transform hover:scale-125 hover:bg-hover"
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
