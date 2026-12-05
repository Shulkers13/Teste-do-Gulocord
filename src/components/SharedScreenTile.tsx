import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, Maximize, Minimize, Monitor } from "lucide-react";
import { useStore } from "../store";
import VideoFeed from "./VideoFeed";

const control = "inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-semibold text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export default function SharedScreenTile({ ownerId, title, stream, wide }: {
  ownerId: string;
  title: string;
  stream: MediaStream;
  wide?: boolean;
}) {
  const frame = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const inlineFullscreen = useRef<HTMLButtonElement>(null);
  const visibilityButton = useRef<HTMLButtonElement>(null);
  const exitButton = useRef<HTMLButtonElement>(null);
  const requesting = useRef(false);
  const restoreVisibilityFocus = useRef(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const hidden = useStore((s) => s.hiddenScreenViews.includes(ownerId));
  const toggleView = useStore((s) => s.toggleScreenView);
  const showToast = useStore((s) => s.showToast);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const sync = () => setFullscreen(document.fullscreenElement === element);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  useLayoutEffect(() => {
    if (!expanded || !dialog.current) return;
    try {
      if (!dialog.current.open) dialog.current.showModal();
      exitButton.current?.focus();
    } catch {
      setExpanded(false);
      showToast("O navegador não permite ampliar esta tela.");
    }
  }, [expanded, showToast]);

  useLayoutEffect(() => {
    if (!expanded && restoreVisibilityFocus.current) {
      restoreVisibilityFocus.current = false;
      visibilityButton.current?.focus({ preventScroll: true });
    }
  }, [hidden, expanded]);

  const closeFullscreen = () => {
    if (dialog.current?.open) dialog.current.close();
    if (frame.current && document.fullscreenElement === frame.current) {
      void document.exitFullscreen().catch(() => {});
    }
  };

  const toggleFullscreen = async () => {
    const element = frame.current;
    if (hidden || !element) return;
    if (dialog.current?.open || document.fullscreenElement === element) {
      closeFullscreen();
      return;
    }
    if (requesting.current) return;
    requesting.current = true;
    try {
      if (document.fullscreenEnabled && element.requestFullscreen) {
        try {
          await element.requestFullscreen();
          return;
        } catch {
          // The embedded preview or mobile browser may block native fullscreen.
        }
      }
      if (element.isConnected) setExpanded(true);
    } finally {
      requesting.current = false;
    }
  };

  const own = ownerId === "me";
  const hideLabel = own ? "Ocultar prévia" : "Ocultar tela";
  const showLabel = own ? "Mostrar prévia" : "Ver tela";
  const toggleVisibility = () => {
    restoreVisibilityFocus.current = true;
    if (!hidden) closeFullscreen();
    toggleView(ownerId);
  };

  const player = (large: boolean, inDialog = false) => {
    const label = large ? "Sair da tela cheia" : "Tela cheia";
    const FullscreenIcon = large ? Minimize : Maximize;
    return (
      <>
        <div className="relative min-h-0 flex-1">
          {hidden ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-2 py-3 text-center">
              <EyeOff size={23} className="text-white/50" aria-hidden="true" />
              <p className="text-xs text-white/75 @min-[220px]/share:text-sm">
                {own ? "Prévia oculta. Você continua compartilhando." : "Tela oculta para você."}
              </p>
              <button
                ref={inDialog ? undefined : visibilityButton}
                type="button"
                onClick={toggleVisibility}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md bg-white/10 px-3 text-xs font-semibold text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <Eye size={15} aria-hidden="true" /> {showLabel}
              </button>
            </div>
          ) : (!expanded || inDialog) && <VideoFeed stream={stream} label={title} />}
        </div>
        <div className="flex min-w-0 shrink-0 items-center gap-1 border-t border-white/10 bg-[#1b1c20] px-2 py-1">
          <div className="mr-1 flex min-w-0 flex-1 items-center gap-2 pl-1">
            <Monitor size={15} className="hidden shrink-0 text-white/65 @min-[220px]/share:block" aria-hidden="true" />
            <span className="truncate text-xs font-semibold @min-[220px]/share:text-sm" title={title}>{title}</span>
          </div>
          {!hidden && (
            <>
              <button
                ref={inDialog ? undefined : visibilityButton}
                type="button"
                onClick={toggleVisibility}
                className={control}
                title={hideLabel}
                aria-label={hideLabel}
              >
                <EyeOff size={17} aria-hidden="true" />
                <span className="hidden @min-[420px]/share:inline">{hideLabel}</span>
              </button>
              <button
                ref={inDialog ? exitButton : inlineFullscreen}
                type="button"
                onClick={() => void toggleFullscreen()}
                className={control}
                title={label}
                aria-label={label}
              >
                <FullscreenIcon size={17} aria-hidden="true" />
                <span className="hidden @min-[360px]/share:inline">{label}</span>
              </button>
            </>
          )}
        </div>
      </>
    );
  };

  return (
    <>
      <section
        ref={frame}
        aria-label={title}
        className={`@container/share relative flex min-h-[180px] min-w-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-[#111215] text-white fullscreen:rounded-none fullscreen:border-0 ${wide ? "col-span-full" : ""}`}
      >
        {player(fullscreen)}
      </section>
      {expanded && createPortal(
        <dialog
          ref={dialog}
          aria-label={`Tela cheia: ${title}`}
          onClose={() => {
            setExpanded(false);
            inlineFullscreen.current?.focus({ preventScroll: true });
          }}
          className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-[#111215] p-0 text-white"
        >
          <div className="@container/share flex h-full min-w-0 flex-col">{player(true, true)}</div>
        </dialog>,
        document.body,
      )}
    </>
  );
}