import { useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Loader2, ScreenShare, ScreenShareOff, X } from "lucide-react";
import { SCREEN_FRAME_RATES, SCREEN_RESOLUTIONS, screenShareProfile } from "../screenShare";
import { useSettings } from "../settings";
import { useStore } from "../store";

const selectClass = "w-full rounded-md bg-input px-3 py-2 text-sm text-dtext outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function ScreenShareOptions() {
  const fieldId = useId();
  const resolution = useSettings((s) => s.screenResolution);
  const fps = useSettings((s) => s.screenFps);
  const update = useStore((s) => s.setScreenSharePreferences);
  const profile = screenShareProfile({ screenResolution: resolution, screenFps: fps });

  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="min-w-0">
        <label htmlFor={`${fieldId}-resolution`} className="mb-1.5 block text-xs font-semibold text-muted">Resolução</label>
        <select
          id={`${fieldId}-resolution`}
          value={profile.height}
          className={selectClass}
          onChange={(e) => {
            const choice = SCREEN_RESOLUTIONS.find(({ value }) => String(value) === e.currentTarget.value);
            if (choice) update({ screenResolution: choice.value });
          }}
        >
          {SCREEN_RESOLUTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div className="min-w-0">
        <label htmlFor={`${fieldId}-fps`} className="mb-1.5 block text-xs font-semibold text-muted">FPS</label>
        <select
          id={`${fieldId}-fps`}
          value={profile.fps}
          className={selectClass}
          onChange={(e) => {
            const choice = SCREEN_FRAME_RATES.find((value) => String(value) === e.currentTarget.value);
            if (choice) update({ screenFps: choice });
          }}
        >
          {SCREEN_FRAME_RATES.map((value) => <option key={value} value={value}>{value} FPS</option>)}
        </select>
      </div>
    </div>
  );
}

function SharePanel({ id, anchor, close }: {
  id: string;
  anchor: RefObject<HTMLDivElement | null>;
  close: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const sharing = useStore((s) => s.screenOn);
  const start = useStore((s) => s.toggleScreen);

  useLayoutEffect(() => {
    const trigger = document.activeElement;
    const place = () => {
      if (!anchor.current || !panel.current) return;
      const rect = anchor.current.getBoundingClientRect();
      const above = rect.top > window.innerHeight - rect.bottom;
      const space = above ? rect.top : window.innerHeight - rect.bottom;
      const style = panel.current.style;
      style.left = `${Math.max(12, Math.min(rect.right - panel.current.offsetWidth, window.innerWidth - panel.current.offsetWidth - 12))}px`;
      style.maxHeight = `${Math.max(0, space - 20)}px`;
      style.top = above ? "auto" : `${rect.bottom + 8}px`;
      style.bottom = above ? `${window.innerHeight - rect.top + 8}px` : "auto";
    };
    const onOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !anchor.current?.contains(target)) close();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      if (trigger instanceof HTMLElement) trigger.focus();
    };
    place();
    panel.current?.querySelector("select")?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("keydown", onEscape);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("keydown", onEscape);
    };
  }, [anchor, close]);

  return createPortal(
    <div
      id={id}
      ref={panel}
      role="dialog"
      aria-label="Configurações da transmissão de tela"
      className="pop-in fixed z-[65] w-[min(19rem,calc(100vw-24px))] overflow-y-auto rounded-lg border border-active bg-side p-4 text-dtext shadow-xl"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-display text-base font-semibold">Transmissão de tela</h2>
        <button type="button" onClick={close} aria-label="Fechar ajustes de tela" className="rounded p-1 text-muted hover:bg-hover hover:text-dtext">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <ScreenShareOptions />
      <p className="mt-3 text-xs leading-relaxed text-muted">
        {sharing ? "Ajustes aplicados sem interromper a transmissão. " : ""}
        A qualidade real depende da tela, do navegador e da conexão.
      </p>
      {!sharing && (
        <button
          type="button"
          onClick={() => { close(); void start(); }}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-md bg-accent px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
        >
          <ScreenShare size={16} aria-hidden="true" /> Escolher tela
        </button>
      )}
    </div>,
    document.body,
  );
}

export default function ScreenShareControls({ compact = false }: { compact?: boolean }) {
  const id = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const sharing = useStore((s) => s.screenOn);
  const starting = useStore((s) => s.screenStarting);
  const toggle = useStore((s) => s.toggleScreen);
  // Câmera e tela só existem dentro da call (controles inferiores do CallView).
  const canOpen = !starting && !sharing;
  const label = starting ? "Selecionando tela" : sharing ? "Parar de compartilhar tela" : "Compartilhar tela";
  const surface = compact ? "bg-side hover:bg-active" : "bg-accent hover:bg-accent-hover";
  const Icon = starting ? Loader2 : sharing ? ScreenShareOff : ScreenShare;

  return (
    <div ref={anchor} className="flex shrink-0 items-stretch">
      <button
        type="button"
        onClick={() => {
          if (sharing) {
            setOpen(false);
            void toggle();
          } else setOpen((value) => !value);
        }}
        disabled={starting}
        aria-label={label}
        aria-haspopup={canOpen ? "dialog" : undefined}
        aria-expanded={canOpen ? open : undefined}
        aria-controls={canOpen && open ? id : undefined}
        title={label}
        className={`flex items-center justify-center gap-2 transition-colors disabled:opacity-60 ${surface} ${
          sharing ? "rounded-l-md" : "rounded-md"
        } ${compact ? `h-10 w-10 sm:h-12 sm:w-14 ${sharing ? "text-online" : "text-dtext"}` : "px-3 py-1.5 text-[13px] font-semibold text-white"}`}
      >
        <Icon size={compact ? 20 : 16} aria-hidden="true" className={starting ? "animate-spin" : undefined} />
        {!compact && <span className="hidden sm:inline">{sharing ? "Parar tela" : label}</span>}
      </button>
      {sharing && (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-label="Ajustar qualidade da transmissão"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          title="Ajustar resolução e FPS"
          className={`grid w-7 place-items-center rounded-r-md border-l border-rail/50 transition-colors ${surface} ${compact ? "text-muted" : "text-white"}`}
        >
          <ChevronDown size={15} aria-hidden="true" className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      )}
      {open && <SharePanel id={id} anchor={anchor} close={close} />}
    </div>
  );
}