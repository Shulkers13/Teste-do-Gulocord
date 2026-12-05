import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Trash2,
  User,
} from "lucide-react";
import Logo from "./Logo";
import { MIN_PASSWORD, useAuth } from "../auth";
import { useAdmin } from "../admin";
import { fileToAvatar } from "../utils/avatar";

const inputCls =
  "w-full rounded bg-rail px-3 py-2.5 text-[15px] font-medium text-dtext placeholder-faint outline-none ring-accent transition-shadow focus:ring-2";

export default function AuthScreen() {
  const [mode, setMode] = useState<"user" | "admin">("user");
  const [name, setName] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [touchedPhoto, setTouchedPhoto] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const users = useAuth((s) => s.users);
  const enter = useAuth((s) => s.enter);
  const notice = useAuth((s) => s.notice);
  const setNotice = useAuth((s) => s.setNotice);
  const loginAdmin = useAdmin((s) => s.login);

  const cleanName = name.trim();
  const matchedUser = cleanName
    ? users.find((u) => u.id !== "admin" && u.name.toLowerCase() === cleanName.toLowerCase())
    : undefined;
  const previewPhoto = touchedPhoto ? photo : (matchedUser?.avatar ?? null);

  const switchMode = (next: "user" | "admin") => {
    setMode(next);
    setPassword("");
    setError(null);
    setShowPwd(false);
  };

  const onPhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setProcessingPhoto(true);
    try {
      const dataUrl = await fileToAvatar(file);
      setPhoto(dataUrl);
      setTouchedPhoto(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar essa imagem.");
    } finally {
      setProcessingPhoto(false);
    }
  };

  const removePhoto = () => {
    setPhoto(null);
    setTouchedPhoto(true);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setNotice(null);
    if (mode === "admin") {
      if (!loginAdmin(password)) setError("Senha de administrador incorreta.");
      return;
    }
    setLoading(true);
    // Render free tier can take a while to wake up: explain instead of looking stuck.
    const slowTimer = window.setTimeout(() => setSlow(true), 4000);
    try {
      const err = await enter(name, password, touchedPhoto ? photo : undefined);
      if (err) setError(err);
    } finally {
      window.clearTimeout(slowTimer);
      setSlow(false);
      setLoading(false);
    }
  };

  return (
    <div className="relative flex h-full items-center justify-center overflow-y-auto bg-chat p-4">
      {/* decorative blurred blobs */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-blurple/30 blur-3xl" />
        <div className="absolute -bottom-40 -right-20 h-96 w-96 rounded-full bg-online/20 blur-3xl" />
      </div>

      <div className="pop-in relative w-full max-w-[420px] rounded-lg bg-side p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <Logo className="max-w-[280px]" />
          <h1 className="mt-6 font-display text-[24px] font-extrabold text-dtext">
            {mode === "admin" ? "Acesso administrativo" : "Bem-vindo de volta!"}
          </h1>
          <p className="mt-1 text-[15px] text-muted">
            {mode === "admin"
              ? "Digite a senha para abrir o painel de administração."
              : "Entre com seu nome e senha. Seu perfil fica guardado nela."}
          </p>
        </div>

        {notice && !error && (
          <div
            role="status"
            className="fade-in mt-5 flex items-start gap-2 rounded border border-idle/40 bg-idle/10 p-3 text-[13px] font-medium text-dtext"
          >
            <ShieldCheck size={16} className="mt-px shrink-0 text-idle" />
            {notice}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="fade-in mt-5 flex items-start gap-2 rounded border border-dnd/40 bg-dnd/15 p-3 text-[13px] font-medium text-[#ffb3b4]"
          >
            <AlertCircle size={16} className="mt-px shrink-0" />
            {error}
          </div>
        )}

        <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
          {mode === "user" ? (
            <>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[12px] font-bold uppercase tracking-wide text-muted">
                    Foto de perfil
                  </span>
                  <span className="text-[11px] font-medium text-faint">Opcional</span>
                </div>

                <div className="flex items-center gap-4 rounded-md bg-rail/70 p-3">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={processingPhoto}
                    aria-label="Escolher foto de perfil"
                    className="group relative flex h-16 w-16 shrink-0 items-center justify-center overflow-visible rounded-full transition-transform hover:scale-[1.03] disabled:opacity-60"
                  >
                    <span
                      className="flex h-full w-full items-center justify-center overflow-hidden rounded-full font-display text-[24px] font-bold text-white"
                      style={{
                        backgroundColor: previewPhoto
                          ? "transparent"
                          : (matchedUser?.color ?? "#5865f2"),
                      }}
                    >
                      {processingPhoto ? (
                        <Loader2 size={22} className="animate-spin" />
                      ) : previewPhoto ? (
                        <img
                          src={previewPhoto}
                          alt="Prévia da foto de perfil"
                          className="h-full w-full object-cover"
                        />
                      ) : cleanName ? (
                        cleanName.charAt(0).toUpperCase()
                      ) : (
                        <User size={26} />
                      )}
                    </span>
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-rail bg-accent text-white shadow">
                      <Camera size={12} />
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        disabled={processingPhoto}
                        className="inline-flex items-center gap-1.5 rounded bg-input px-3 py-1.5 text-[13px] font-semibold text-dtext transition-colors hover:bg-hover disabled:opacity-60"
                      >
                        <Camera size={14} />
                        {previewPhoto ? "Trocar foto" : "Escolher foto"}
                      </button>
                      {previewPhoto && (
                        <button
                          type="button"
                          onClick={removePhoto}
                          aria-label="Remover foto de perfil"
                          className="inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-[13px] font-semibold text-muted transition-colors hover:bg-dnd/15 hover:text-dnd"
                        >
                          <Trash2 size={14} />
                          Remover
                        </button>
                      )}
                    </div>
                    <p className="mt-1.5 text-[12px] text-faint">
                      Clique para enviar uma imagem do seu dispositivo.
                    </p>
                  </div>
                </div>

                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  aria-label="Enviar foto de perfil"
                  className="hidden"
                  onChange={onPhotoChange}
                />
              </div>

              <label className="block">
                <span className="mb-2 block text-[12px] font-bold uppercase tracking-wide text-muted">
                  Nome
                </span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="ex.: rafa"
                  maxLength={32}
                  autoComplete="username"
                  autoFocus
                  className={inputCls}
                />
              </label>

              <label className="block">
                <span className="mb-2 flex items-center justify-between text-[12px] font-bold uppercase tracking-wide text-muted">
                  Senha
                  <span className="text-[11px] font-medium normal-case tracking-normal text-faint">
                    mínimo de {MIN_PASSWORD} caracteres
                  </span>
                </span>
                <div className="relative">
                  <input
                    type={showPwd ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Senha do seu perfil"
                    autoComplete="current-password"
                    maxLength={128}
                    className={`${inputCls} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={showPwd ? "Ocultar senha" : "Mostrar senha"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-faint transition-colors hover:text-dtext"
                  >
                    {showPwd ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </label>
            </>
          ) : (
            <label className="block">
              <span className="mb-2 block text-[12px] font-bold uppercase tracking-wide text-muted">
                Senha do administrador
              </span>
              <div className="relative">
                <input
                  type={showPwd ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Digite a senha admin"
                  autoComplete="off"
                  autoFocus
                  className={`${inputCls} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-faint transition-colors hover:text-dtext"
                >
                  {showPwd ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>
          )}

          <button
            type="submit"
            disabled={processingPhoto || loading}
            className="flex w-full items-center justify-center gap-2 rounded bg-accent py-2.5 text-[15px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading && <Loader2 size={17} className="animate-spin" />}
            {mode === "admin" ? "Abrir painel admin" : loading ? "Entrando…" : "Entrar"}
          </button>
          {slow && (
            <p className="fade-in -mt-2 text-center text-[12px] text-faint" role="status">
              Acordando o servidor… isso pode levar alguns segundos.
            </p>
          )}
        </form>

        {mode === "user" ? (
          <>
            <p className="mt-5 text-center text-[12px] leading-relaxed text-faint">
              Nome novo cria seu perfil protegido por essa senha. Nome que já existe só entra com a senha
              certa — ninguém mais consegue usar seu perfil.
            </p>
            <div className="mt-5 border-t border-active pt-5 text-center">
              <button
                type="button"
                onClick={() => switchMode("admin")}
                className="inline-flex items-center gap-2 text-[13px] font-semibold text-muted transition-colors hover:text-dtext"
              >
                <ShieldCheck size={16} />
                Entrar como administrador
              </button>
            </div>
          </>
        ) : (
          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={() => switchMode("user")}
              className="inline-flex items-center gap-2 text-[13px] font-semibold text-muted transition-colors hover:text-dtext"
            >
              <ArrowLeft size={16} />
              Voltar ao login
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
