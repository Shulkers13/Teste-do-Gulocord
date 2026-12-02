import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { MIN_PASSWORD, useAuth } from "../auth";
import { ADMIN_USER_ID } from "../admin";
import { useStore } from "../store";

const fieldCls =
  "w-full rounded-md bg-input px-3 py-2 text-[14px] text-dtext placeholder-faint outline-none focus:ring-2 focus:ring-accent";

/** "Conta e segurança": shows how the profile is protected and lets the user change the password. */
export default function PasswordSection() {
  const me = useAuth((s) => s.users.find((u) => u.id === s.sessionUserId));
  const changePassword = useAuth((s) => s.changePassword);
  const showToast = useStore((s) => s.showToast);

  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!me || me.id === ADMIN_USER_ID) {
    return <p className="text-[13px] text-muted">A conta de administrador usa a senha de admin.</p>;
  }

  const protectedHere = me.server ? "no servidor" : "neste navegador";

  const reset = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
    setShow(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next.length < MIN_PASSWORD) return setError(`A nova senha precisa ter pelo menos ${MIN_PASSWORD} caracteres.`);
    if (next !== confirm) return setError("A confirmação não confere com a nova senha.");
    if (next === current) return setError("A nova senha precisa ser diferente da atual.");
    setSaving(true);
    const err = await changePassword(current, next);
    setSaving(false);
    if (err) return setError(err);
    reset();
    setOpen(false);
    showToast(me.server ? "Senha trocada. Outros aparelhos foram desconectados." : "Senha trocada.");
  };

  return (
    <div>
      <div className="flex items-center gap-3 rounded-md bg-input px-3 py-2.5">
        <ShieldCheck size={18} className="shrink-0 text-online" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-dtext">{me.name}</p>
          <p className="text-[12px] text-faint">Perfil protegido por senha ({protectedHere})</p>
        </div>
        {!open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            <KeyRound size={14} />
            Trocar senha
          </button>
        )}
      </div>

      {open && (
        <form onSubmit={submit} className="fade-in mt-3 space-y-2" noValidate>
          <div className="relative">
            <input
              type={show ? "text" : "password"}
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              placeholder="Senha atual"
              aria-label="Senha atual"
              autoComplete="current-password"
              autoFocus
              className={`${fieldCls} pr-10`}
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? "Ocultar senhas" : "Mostrar senhas"}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-faint hover:text-dtext"
            >
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
          <input
            type={show ? "text" : "password"}
            value={next}
            onChange={(e) => setNext(e.target.value)}
            placeholder={`Nova senha (mín. ${MIN_PASSWORD} caracteres)`}
            aria-label="Nova senha"
            autoComplete="new-password"
            maxLength={128}
            className={fieldCls}
          />
          <input
            type={show ? "text" : "password"}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Confirmar nova senha"
            aria-label="Confirmar nova senha"
            autoComplete="new-password"
            maxLength={128}
            className={fieldCls}
          />
          {error && (
            <p role="alert" className="text-[12px] text-dnd">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                reset();
                setOpen(false);
              }}
              className="px-3 py-1.5 text-[13px] font-semibold text-muted hover:text-dtext"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-60"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              Salvar nova senha
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
