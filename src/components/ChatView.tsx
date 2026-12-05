import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  Download,
  FileText,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  Paperclip,
  Smile,
  SmilePlus,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { useStore } from "../store";
import { useAdmin } from "../admin";
import { useMemberMenu, useRoster } from "../hooks";
import type { Attachment, Member, Message } from "../types";
import Avatar from "./Avatar";
import EmojiPicker from "./EmojiPicker";
import GifPicker, { type GifPick } from "./GifPicker";
import VoiceRecorder from "./VoiceRecorder";
import AudioPlayer from "./AudioPlayer";
import { DmHeaderButton } from "./DmButton";
import { renderContent, clockTime, dayLabel } from "../utils/format";
import {
  blobToDataUrl,
  downloadAttachment,
  downloadDataUrl,
  fileToDataUrl,
  formatBytes,
} from "../utils/files";

/** Maximum attachment size accepted in the composer. */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

/** Full-screen viewer so chat images can be opened directly from the site. */
export function ImageLightbox({
  src,
  name,
  onClose,
}: {
  src: string;
  name: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fade-in fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-6"
      role="dialog"
      aria-label={`Imagem: ${name}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <img
        src={src}
        alt={name}
        className="max-h-full max-w-full rounded-lg shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      />
      <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-lg bg-rail/95 px-4 py-2.5 shadow-xl">
        <p className="max-w-[320px] truncate text-[13px] font-semibold text-dtext">{name}</p>
        <button
          type="button"
          onClick={() => downloadDataUrl(src, name)}
          aria-label="Baixar imagem"
          title="Baixar imagem"
          className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-accent-hover"
        >
          <Download size={14} />
          Baixar
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar imagem"
          title="Fechar"
          className="flex items-center justify-center rounded-md p-1.5 text-muted transition-colors hover:bg-hover hover:text-dtext"
        >
          <X size={18} />
        </button>
      </div>
    </div>,
    document.body
  );
}

/** Image, audio or file someone sent in the channel. */
export function AttachmentView({
  attachment,
  onOpenImage,
}: {
  attachment: Attachment;
  onOpenImage: (src: string, name: string) => void;
}) {
  const src = attachment.dataUrl ?? attachment.url ?? "";
  if (attachment.kind === "audio") {
    if (!src) return null;
    return (
      <AudioPlayer
        src={src}
        name={attachment.name}
        durationSec={attachment.durationSec}
        onDownload={() => void downloadAttachment(attachment)}
      />
    );
  }
  if (attachment.kind === "image") {
    if (!src) return null;
    return (
      <button
        type="button"
        onClick={() => onOpenImage(src, attachment.name)}
        title={`Abrir imagem: ${attachment.name}`}
        className="mt-1.5 block cursor-zoom-in overflow-hidden rounded-lg border border-rail transition-opacity hover:opacity-90"
      >
        <img
          src={src}
          alt={attachment.name}
          loading="lazy"
          className="max-h-[320px] max-w-[360px] object-contain"
        />
      </button>
    );
  }
  return (
    <div className="mt-1.5 flex w-full max-w-[400px] items-center gap-2.5 rounded-lg border border-rail bg-side p-2.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-rail text-muted">
        <FileText size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold text-dtext" title={attachment.name}>
          {attachment.name}
        </p>
        <p className="text-[12px] text-faint">{formatBytes(attachment.size)}</p>
      </div>
      <button
        type="button"
        onClick={() => void downloadAttachment(attachment)}
        aria-label={`Baixar arquivo ${attachment.name}`}
        title="Baixar arquivo"
        className="flex shrink-0 items-center justify-center rounded-md p-2 text-muted transition-colors hover:bg-hover hover:text-dtext"
      >
        <Download size={18} />
      </button>
    </div>
  );
}

const FALLBACK: Member = { id: "?", name: "Desconhecido", color: "#777", status: "offline" };

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

function DayDivider({ ts }: { ts: number }) {
  return (
    <div className="mx-4 my-4 flex items-center gap-3">
      <span className="h-px flex-1 bg-active" />
      <span className="text-[12px] font-semibold text-faint">{dayLabel(ts)}</span>
      <span className="h-px flex-1 bg-active" />
    </div>
  );
}

/** Marcador central: fulano entrou/saiu da sala. */
function SystemMarker({ text, ts }: { text: string; ts: number }) {
  const leaving = text.includes("saiu");
  const Icon = leaving ? LogOut : LogIn;
  return (
    <div className="my-3 flex items-center justify-center gap-2 px-4 text-[13px] text-faint">
      <span className="h-px w-10 bg-active" />
      <Icon size={14} className={leaving ? "text-dnd" : "text-online"} />
      <span className="font-medium">{text}</span>
      <span className="text-[11px]">{clockTime(ts)}</span>
      <span className="h-px w-10 bg-active" />
    </div>
  );
}

function MessageItem({
  m,
  author,
  grouped,
  onReact,
  onMenu,
  onOpenImage,
  onDelete,
}: {
  m: Message;
  author: Member;
  grouped: boolean;
  onReact: (emoji: string) => void;
  onMenu?: (e: MouseEvent<HTMLElement>) => void;
  onOpenImage: (src: string, name: string) => void;
  onDelete?: () => void;
}) {
  const [picker, setPicker] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  return (
    <div
      onContextMenu={
        onDelete
          ? (e) => {
              e.preventDefault();
              setConfirmingDelete(true);
            }
          : undefined
      }
      className={`group relative flex gap-4 px-4 py-0.5 hover:bg-msg-hover ${grouped ? "" : "mt-3"}`}
    >
      <div className="w-10 shrink-0">
        {grouped ? (
          <span className="block pt-1 text-right text-[10px] text-faint opacity-0 group-hover:opacity-100">
            {clockTime(m.ts)}
          </span>
        ) : onMenu ? (
          <button
            type="button"
            onClick={onMenu}
            onContextMenu={onMenu}
            aria-label={`Opções de ${author.name}`}
            className="rounded-full transition-opacity hover:opacity-85"
          >
            <Avatar member={author} size={40} />
          </button>
        ) : (
          <Avatar member={author} size={40} />
        )}
      </div>

      <div className="min-w-0 flex-1">
        {!grouped && (
          <div className="flex items-baseline gap-2">
            <button
              type="button"
              onClick={onMenu}
              onContextMenu={onMenu}
              disabled={!onMenu}
              className="text-[15px] font-semibold text-dtext enabled:hover:underline"
            >
              {author.name}
            </button>
            <span className="text-[12px] text-faint">{clockTime(m.ts)}</span>
          </div>
        )}
        {m.content && (
          <p className="whitespace-pre-wrap break-words text-[15px] leading-[1.45] text-[#dbdee1]">
            {renderContent(m.content)}
          </p>
        )}
        {m.attachment && <AttachmentView attachment={m.attachment} onOpenImage={onOpenImage} />}
        {m.reactions && m.reactions.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {m.reactions.map((r) => (
              <button
                key={r.emoji}
                onClick={() => onReact(r.emoji)}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[13px] font-semibold transition-transform active:scale-95 ${
                  r.byMe
                    ? "border-online/60 bg-online/15 text-[#b5f0cb]"
                    : "border-transparent bg-side text-muted hover:border-faint"
                }`}
              >
                <span className="text-[14px] leading-none">{r.emoji}</span>
                {r.count}
              </button>
            ))}
          </div>
        )}
        {confirmingDelete && onDelete && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <span>Apagar esta mensagem?</span>
            <button
              type="button"
              onClick={onDelete}
              className="font-semibold text-dnd hover:underline"
            >
              Apagar
            </button>
            <button
              type="button"
              onClick={() => setConfirmingDelete(false)}
              className="font-medium hover:text-dtext"
            >
              Cancelar
            </button>
          </div>
        )}
      </div>

      <div className="absolute -top-3 right-4 hidden items-center rounded-md border border-rail bg-chat shadow-md group-hover:flex">
        <div className="relative">
          <button
            onClick={() => setPicker((v) => !v)}
            aria-label="Reagir"
            className="p-1.5 text-muted transition-colors hover:text-dtext"
          >
            <SmilePlus size={17} />
          </button>
          {picker && (
            <EmojiPicker
              compact
              onClose={() => setPicker(false)}
              onPick={(e) => {
                onReact(e);
                setPicker(false);
              }}
            />
          )}
        </div>
        {onDelete && (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            aria-label="Apagar mensagem"
            title="Apagar mensagem"
            className="p-1.5 text-muted transition-colors hover:text-dnd"
          >
            <Trash2 size={17} />
          </button>
        )}
      </div>
    </div>
  );
}

export default function ChatView() {
  const { all, byId } = useRoster();
  const activeTextId = useStore((s) => s.activeTextId);
  const textChannels = useStore((s) => s.textChannels);
  const voiceChannels = useStore((s) => s.voiceChannels);
  const connectedVoiceId = useStore((s) => s.connectedVoiceId);
  const messages = useStore((s) => s.messages);
  const serverOnline = useStore((s) => s.serverOnline);
  const openText = useStore((s) => s.openText);
  const requestVoice = useStore((s) => s.requestVoice);
  const sendMessage = useStore((s) => s.sendMessage);
  const toggleReaction = useStore((s) => s.toggleReaction);
  const deleteMessage = useStore((s) => s.deleteMessage);
  const isAdmin = useAdmin((s) => s.authenticated);
  const setDrawer = useStore((s) => s.setDrawer);
  const showToast = useStore((s) => s.showToast);
  const openMenu = useMemberMenu();

  const [value, setValue] = useState("");
  const [panel, setPanel] = useState<"emoji" | "gif" | null>(null);
  const [pendingFile, setPendingFile] = useState<Attachment | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; name: string } | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const list = messages[activeTextId] ?? [];
  const onlineCount = all.filter((m) => m.status !== "offline" && !m.isBot).length;

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length, activeTextId]);

  const send = () => {
    const text = value.trim();
    if (!text && !pendingFile) return;
    sendMessage(text, pendingFile ?? undefined);
    setValue("");
    setPendingFile(null);
    setPanel(null);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      send();
    }
  };

  const insertEmoji = (emoji: string) => {
    const el = inputRef.current;
    if (!el) {
      setValue((v) => v + emoji);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next = value.slice(0, start) + emoji + value.slice(end);
    setValue(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + emoji.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const sendGif = (gif: GifPick) => {
    sendMessage(value.trim(), {
      kind: "image",
      name: `${gif.title.slice(0, 60) || "GIF"}.gif`,
      mime: "image/gif",
      size: 0,
      url: gif.url,
    });
    setValue("");
    setPanel(null);
  };

  const sendVoice = async (blob: Blob, durationSec: number, mimeType: string) => {
    if (blob.size > MAX_FILE_BYTES) {
      showToast("Áudio muito grande (máximo de 15 MB).");
      return;
    }
    try {
      const dataUrl = await blobToDataUrl(blob);
      const now = new Date();
      const stamp = `${String(now.getHours()).padStart(2, "0")}h${String(now.getMinutes()).padStart(2, "0")}`;
      const ext = mimeType.includes("mp4") || mimeType.includes("m4a") ? "m4a" : "webm";
      sendMessage("", {
        kind: "audio",
        name: `Áudio ${stamp}.${ext}`,
        mime: mimeType || "audio/webm",
        size: blob.size,
        dataUrl,
        durationSec: Math.max(1, Math.round(durationSec)),
      });
      setVoiceOpen(false);
    } catch {
      showToast("Não foi possível enviar o áudio.");
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      showToast("Arquivo muito grande (máximo de 15 MB).");
      return;
    }
    try {
      const dataUrl = await fileToDataUrl(file);
      setPendingFile({
        kind: file.type.startsWith("image/")
          ? "image"
          : file.type.startsWith("audio/")
            ? "audio"
            : "file",
        name: file.name,
        mime: file.type || "application/octet-stream",
        size: file.size,
        dataUrl,
      });
    } catch {
      showToast("Não foi possível ler esse arquivo.");
    }
  };

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-chat">
      {/* Cabeçalho */}
      <header className="flex h-12 shrink-0 items-center gap-3 px-4">
        <button
          onClick={() => setDrawer(true)}
          aria-label="Abrir menu"
          className="text-muted transition-colors hover:text-dtext md:hidden"
        >
          <Menu size={20} />
        </button>
        <MessageSquare size={20} className="shrink-0 text-dtext" />
        <h1 className="truncate text-[15px] font-bold text-dtext">Sala principal</h1>
        <span className="whitespace-nowrap text-[13px] text-faint">
          · {onlineCount} {onlineCount === 1 ? "pessoa online" : "pessoas online"}
        </span>
        {serverOnline && (
          <span
            className="hidden items-center gap-1 whitespace-nowrap rounded bg-side px-2 py-0.5 text-[11px] font-semibold text-online sm:flex"
            title="Conectado ao servidor em tempo real"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-online" />
            servidor
          </span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <DmHeaderButton />
        </div>
      </header>

      {/* Abas: canais de texto e de voz */}
      <nav className="flex h-11 shrink-0 items-stretch gap-1 overflow-x-auto border-b border-rail px-3">
        {textChannels.map((ch) => {
          const active = activeTextId === ch.id;
          return (
            <button
              key={ch.id}
              onClick={() => openText(ch.id)}
              className={`relative flex items-center gap-1 whitespace-nowrap px-3 text-[15px] font-semibold transition-colors ${
                active ? "text-dtext" : "text-muted hover:text-[#dbdee1]"
              }`}
            >
              <span className="text-faint">#</span> {ch.name}
              {active && <span className="absolute inset-x-0 bottom-0 h-[3px] rounded-t bg-accent" />}
            </button>
          );
        })}
        {voiceChannels.filter((ch) => !ch.private).map((ch) => {
          const connected = connectedVoiceId === ch.id;
          return (
            <button
              key={ch.id}
              onClick={() => requestVoice(ch.id)}
              className={`flex items-center gap-1.5 whitespace-nowrap px-3 text-[15px] font-semibold transition-colors ${
                connected ? "text-online" : "text-muted hover:text-[#dbdee1]"
              }`}
            >
              <Volume2 size={16} />
              {ch.name}
            </button>
          );
        })}
      </nav>

      {/* Mensagens */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto py-4">
        <div className="px-4 pb-4 pt-2">
          <h2 className="font-display text-[26px] font-extrabold text-dtext">
            Bem-vindo(a) à Sala principal!
          </h2>
          <p className="text-[14px] text-muted">
            {list.length === 0
              ? "Ainda não há mensagens. Envie a primeira para começar."
              : "Este é o começo do chat da sala."}
          </p>
        </div>

        {list.map((m, i) => {
          const prev = list[i - 1];
          const author = byId.get(m.authorId) ?? FALLBACK;
          const showDay = !prev || !sameDay(prev.ts, m.ts);
          const grouped =
            !!prev &&
            !showDay &&
            prev.authorId === m.authorId &&
            m.kind !== "system" &&
            prev.kind !== "system" &&
            m.ts - prev.ts < 5 * 60_000;
          return (
            <div key={m.id} className="msg-in">
              {showDay && <DayDivider ts={m.ts} />}
              {m.kind === "system" ? (
                <SystemMarker text={m.content} ts={m.ts} />
              ) : (
                <MessageItem
                  m={m}
                  author={author}
                  grouped={grouped}
                  onReact={(emoji) => toggleReaction(m.id, emoji)}
                  onMenu={byId.has(m.authorId) ? openMenu(m.authorId) : undefined}
                  onOpenImage={(src, name) => setLightbox({ src, name })}
                  onDelete={
                    m.authorId === "me" || isAdmin
                      ? () => deleteMessage(m.id, activeTextId)
                      : undefined
                  }
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Composer */}
      <div className="relative shrink-0 px-4 pb-5 pt-1">
        {panel === "emoji" && (
          <EmojiPicker onClose={() => setPanel(null)} onPick={insertEmoji} />
        )}
        {panel === "gif" && (
          <GifPicker onClose={() => setPanel(null)} onPick={sendGif} />
        )}
        {pendingFile && (
          <div className="fade-in mb-2 flex items-center gap-3 rounded-md border border-rail bg-side p-2">
            {pendingFile.kind === "image" && (pendingFile.dataUrl ?? pendingFile.url) ? (
              <img
                src={pendingFile.dataUrl ?? pendingFile.url}
                alt={`Prévia de ${pendingFile.name}`}
                className="h-12 w-12 shrink-0 rounded object-cover"
              />
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-rail text-muted">
                {pendingFile.kind === "audio" ? <Mic size={20} /> : <FileText size={20} />}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-dtext">{pendingFile.name}</p>
              <p className="text-[12px] text-faint">{formatBytes(pendingFile.size)} · pronto para enviar</p>
            </div>
            <button
              type="button"
              onClick={() => setPendingFile(null)}
              aria-label="Remover anexo"
              title="Remover anexo"
              className="flex shrink-0 items-center justify-center rounded p-1.5 text-muted transition-colors hover:bg-hover hover:text-dtext"
            >
              <X size={16} />
            </button>
          </div>
        )}
        {voiceOpen ? (
          <VoiceRecorder
            onSend={sendVoice}
            onCancel={() => setVoiceOpen(false)}
            onError={(msg) => {
              showToast(msg);
              setVoiceOpen(false);
            }}
          />
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label="Anexar arquivo"
              title="Anexar arquivo"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent text-white transition-colors hover:bg-accent-hover"
            >
              <Paperclip size={18} />
            </button>
            <input ref={fileRef} type="file" className="hidden" onChange={onFile} />
            <button
              type="button"
              onClick={() => setPanel((p) => (p === "emoji" ? null : "emoji"))}
              aria-label="Emojis"
              title="Emojis"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent text-white transition-colors hover:bg-accent-hover"
            >
              <Smile size={18} />
            </button>
            <button
              type="button"
              onClick={() => setPanel((p) => (p === "gif" ? null : "gif"))}
              aria-label="Enviar GIF"
              title="Enviar GIF"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent text-white transition-colors hover:bg-accent-hover"
            >
              <span className="text-[11px] font-extrabold tracking-tight">GIF</span>
            </button>
            <button
              type="button"
              onClick={() => setVoiceOpen(true)}
              aria-label="Gravar áudio"
              title="Gravar áudio"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent text-white transition-colors hover:bg-accent-hover"
            >
              <Mic size={18} />
            </button>
            <input
              ref={inputRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={onKey}
              placeholder="Escreva uma mensagem..."
              className="h-10 min-w-0 flex-1 rounded-lg bg-input px-4 text-[15px] text-dtext placeholder-faint outline-none"
            />
            <button
              type="button"
              onClick={send}
              className="h-10 shrink-0 rounded-md bg-accent px-5 text-[15px] font-semibold text-white transition-colors hover:bg-accent-hover"
            >
              Enviar
            </button>
          </div>
        )}
      </div>

      {lightbox && (
        <ImageLightbox src={lightbox.src} name={lightbox.name} onClose={() => setLightbox(null)} />
      )}
    </div>
  );
}
