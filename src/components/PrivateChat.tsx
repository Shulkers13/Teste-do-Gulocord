import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { ArrowLeft, Mic, Paperclip, Phone, PhoneCall, Smile, Trash2, Video, X } from "lucide-react";
import { activeDmUid, useStore } from "../store";
import { useAdmin } from "../admin";
import { useMe } from "../auth";
import { useAllAccounts, useRoster } from "../hooks";
import { dmChannel } from "../dm";
import { emitOpenChannel, isOnline } from "../net";
import { blobToDataUrl, fileToDataUrl } from "../utils/files";
import { clockTime, renderContent } from "../utils/format";
import type { Attachment, Member } from "../types";
import Avatar from "./Avatar";
import EmojiPicker from "./EmojiPicker";
import GifPicker, { type GifPick } from "./GifPicker";
import VoiceRecorder from "./VoiceRecorder";
import { AttachmentView, ImageLightbox, MAX_FILE_BYTES } from "./ChatView";

export default function PrivateChat() {
  const peerId = useStore((s) => s.dmPeerId);
  const close = useStore((s) => s.closeDm);
  const serverUid = useStore((s) => s.serverUid);
  const messages = useStore((s) => s.messages);
  const sendMessage = useStore((s) => s.sendMessage);
  const deleteMessage = useStore((s) => s.deleteMessage);
  const isAdmin = useAdmin((s) => s.authenticated);
  const showToast = useStore((s) => s.showToast);
  const startPrivateCall = useStore((s) => s.startPrivateCall);
  const serverOnline = useStore((s) => s.serverOnline);
  const connectedVoiceId = useStore((s) => s.connectedVoiceId);
  const outgoingCall = useStore((s) => s.outgoingCall);
  const setView = useStore((s) => s.setView);
  const setDmInboxOpen = useStore((s) => s.setDmInboxOpen);
  const dmIndex = useStore((s) => s.dmIndex);
  const { byId } = useRoster();
  const { accountById } = useAllAccounts();
  const me = useMe();

  const [value, setValue] = useState("");
  const [pending, setPending] = useState<Attachment | null>(null);
  const [lightbox, setLightbox] = useState<{ src: string; name: string } | null>(null);
  const [panel, setPanel] = useState<"emoji" | "gif" | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const channel = peerId ? dmChannel(activeDmUid(serverUid), peerId) : null;
  const list = channel ? (messages[channel] ?? []) : [];
  // Offline people are not in the roster: fall back to known accounts or conversation metadata.
  const saved = channel ? dmIndex[channel] : undefined;
  const peer: Member | undefined = peerId
    ? (byId.get(peerId) ??
      accountById.get(peerId) ??
      (saved
        ? { id: peerId, name: saved.peerName, color: saved.peerColor, avatar: saved.peerAvatar, status: "offline" }
        : undefined))
    : undefined;

  useEffect(() => {
    if (channel && isOnline()) emitOpenChannel(channel);
  }, [channel]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length, channel]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && !lightbox && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close, lightbox]);

  if (!peerId || !channel || !peer) return null;

  const privateCallId = serverUid ? `priv:${[serverUid, peerId].sort().join(":")}` : null;
  const inCallWithPeer = !!privateCallId && connectedVoiceId === privateCallId;
  const callHint = !serverOnline
    ? "Conecte ao servidor para ligar"
    : peer.status === "offline"
      ? `${peer.name} está offline`
      : outgoingCall
        ? "Você já está ligando para alguém"
        : null;
  const canCall = !callHint;

  const send = () => {
    const text = value.trim();
    if (!text && !pending) return;
    sendMessage(text, pending ?? undefined, channel);
    setValue("");
    setPending(null);
    setPanel(null);
  };

  const insertEmoji = (emoji: string) => {
    const el = inputRef.current;
    if (!el) {
      setValue((v) => v + emoji);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    setValue(value.slice(0, start) + emoji + value.slice(end));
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
    }, channel);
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
      }, channel);
      setVoiceOpen(false);
    } catch {
      showToast("Não foi possível enviar o áudio.");
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return showToast("Arquivo muito grande (máximo de 15 MB).");
    try {
      const dataUrl = await fileToDataUrl(file);
      setPending({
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
    <div
      className="fade-in fixed inset-0 z-[75] flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div className="pop-in flex h-[min(620px,90vh)] w-full max-w-[560px] flex-col overflow-hidden rounded-lg bg-chat shadow-2xl">
        <header className="flex shrink-0 items-center gap-3 border-b border-rail px-4 py-3">
          <button
            onClick={() => {
              close();
              setDmInboxOpen(true);
            }}
            aria-label="Voltar para mensagens diretas"
            title="Todas as mensagens diretas"
            className="-ml-1 rounded p-1.5 text-muted transition-colors hover:bg-hover hover:text-dtext"
          >
            <ArrowLeft size={19} />
          </button>
          <Avatar member={peer} size={36} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-[16px] font-bold text-dtext">{peer.name}</h2>
            <p className="text-[12px] text-faint">
              {peer.status === "offline" ? "Offline · a mensagem fica salva para quando entrar" : "Conversa privada · só vocês dois"}
            </p>
          </div>
          {inCallWithPeer ? (
            <button
              onClick={() => {
                setView("call");
                close();
              }}
              className="flex items-center gap-1.5 rounded-md bg-online px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-online/85"
            >
              <PhoneCall size={15} />
              Voltar à chamada
            </button>
          ) : (
            <>
              <button
                onClick={() => startPrivateCall(peerId, false)}
                disabled={!canCall}
                aria-label={`Ligar para ${peer.name}`}
                title={callHint ?? `Ligar para ${peer.name}`}
                className="rounded-md p-2 text-muted transition-colors hover:bg-hover hover:text-online disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted"
              >
                <Phone size={19} />
              </button>
              <button
                onClick={() => startPrivateCall(peerId, true)}
                disabled={!canCall}
                aria-label={`Chamada de vídeo com ${peer.name}`}
                title={callHint ?? `Chamada de vídeo com ${peer.name}`}
                className="rounded-md p-2 text-muted transition-colors hover:bg-hover hover:text-online disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted"
              >
                <Video size={19} />
              </button>
            </>
          )}
          <span className="mx-0.5 h-6 w-px bg-active" />
          <button
            onClick={close}
            aria-label="Fechar conversa privada"
            className="rounded p-1.5 text-muted transition-colors hover:bg-hover hover:text-dtext"
          >
            <X size={19} />
          </button>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto py-4">
          <p className="mb-4 text-center text-[12px] text-faint">
            Este é o começo da sua conversa privada com {peer.name}.
          </p>
          {list.map((m) => {
            if (m.kind === "system") {
              return (
                <div key={m.id} className="msg-in my-3 flex justify-center px-4">
                  <span className="flex items-center gap-2 rounded-full bg-side px-3 py-1 text-[12px] text-muted">
                    {m.content}
                    <span className="text-[11px] text-faint">{clockTime(m.ts)}</span>
                  </span>
                </div>
              );
            }
            const mine = m.authorId === "me";
            // Resolve our own avatar from the active profile, never from the peer fallback.
            const author = mine ? me : (byId.get(m.authorId) ?? accountById.get(m.authorId) ?? peer);
            const canDelete = mine || isAdmin;
            const confirmingDelete = confirmingDeleteId === m.id;
            return (
              <div
                key={m.id}
                onContextMenu={
                  canDelete
                    ? (e) => {
                        e.preventDefault();
                        setConfirmingDeleteId(m.id);
                      }
                    : undefined
                }
                className="msg-in group mb-3 flex gap-3 px-4"
              >
                <Avatar member={author} size={32} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className={`text-[14px] font-semibold ${mine ? "text-online" : "text-dtext"}`}>
                      {mine ? "Você" : author.name}
                    </span>
                    <span className="text-[11px] text-faint">{clockTime(m.ts)}</span>
                    {canDelete && !confirmingDelete && (
                      <button
                        type="button"
                        onClick={() => setConfirmingDeleteId(m.id)}
                        aria-label="Apagar mensagem"
                        title="Apagar mensagem"
                        className="ml-auto rounded p-1 text-muted opacity-0 transition-opacity hover:text-dnd group-hover:opacity-100"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                  {m.content && (
                    <p className="whitespace-pre-wrap break-words text-[14px] leading-snug text-[#dbdee1]">
                      {renderContent(m.content)}
                    </p>
                  )}
                  {m.attachment && (
                    <AttachmentView
                      attachment={m.attachment}
                      onOpenImage={(src, name) => setLightbox({ src, name })}
                    />
                  )}
                  {canDelete && confirmingDelete && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                      <span>Apagar esta mensagem?</span>
                      <button
                        type="button"
                        onClick={() => deleteMessage(m.id, channel)}
                        className="font-semibold text-dnd hover:underline"
                      >
                        Apagar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDeleteId(null)}
                        className="font-medium hover:text-dtext"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="relative shrink-0 border-t border-rail p-3">
          {panel === "emoji" && (
            <EmojiPicker onClose={() => setPanel(null)} onPick={insertEmoji} />
          )}
          {panel === "gif" && (
            <GifPicker onClose={() => setPanel(null)} onPick={sendGif} />
          )}
          {pending && (
            <div className="mb-2 flex items-center gap-2 rounded-md bg-side p-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate text-dtext">📎 {pending.name}</span>
              <button
                onClick={() => setPending(null)}
                aria-label="Remover anexo"
                className="rounded p-1 text-muted hover:text-dtext"
              >
                <X size={15} />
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
                onClick={() => fileRef.current?.click()}
                aria-label="Anexar arquivo"
                title="Anexar arquivo"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-hover"
              >
                <Paperclip size={18} />
              </button>
              <input ref={fileRef} type="file" className="hidden" onChange={onFile} />
              <button
                onClick={() => setPanel((p) => (p === "emoji" ? null : "emoji"))}
                aria-label="Emojis"
                title="Emojis"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-hover"
              >
                <Smile size={18} />
              </button>
              <button
                onClick={() => setPanel((p) => (p === "gif" ? null : "gif"))}
                aria-label="Enviar GIF"
                title="Enviar GIF"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-hover"
              >
                <span className="text-[11px] font-extrabold tracking-tight">GIF</span>
              </button>
              <button
                onClick={() => setVoiceOpen(true)}
                aria-label="Gravar áudio"
                title="Gravar áudio"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-hover"
              >
                <Mic size={18} />
              </button>
              <input
                ref={inputRef}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder={`Mensagem para ${peer.name}...`}
                className="h-10 min-w-0 flex-1 rounded-lg bg-input px-3 text-[14px] text-dtext placeholder-faint outline-none"
              />
              <button
                onClick={send}
                className="h-10 shrink-0 rounded-md bg-accent px-4 text-[14px] font-semibold text-white hover:bg-accent-hover"
              >
                Enviar
              </button>
            </div>
          )}
        </div>
      </div>

      {lightbox && (
        <ImageLightbox src={lightbox.src} name={lightbox.name} onClose={() => setLightbox(null)} />
      )}
    </div>
  );
}
