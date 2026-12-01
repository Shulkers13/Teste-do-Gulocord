import { useState, type FormEvent } from "react";
import { Lock } from "lucide-react";
import { useStore } from "../store";

export default function PasswordModal({ id }: { id: string }) {
  const channel = useStore((s) => s.voiceChannels.find((c) => c.id === id));
  const submitPassword = useStore((s) => s.submitPassword);
  const close = useStore((s) => s.closePasswordPrompt);
  const [password, setPassword] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    submitPassword(id, password);
  };

  return (
    <div
      className="fade-in fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <form onSubmit={submit} className="pop-in w-full max-w-[400px] rounded-lg bg-chat p-6 shadow-2xl">
        <h2 className="flex items-center gap-2 font-display text-[20px] font-extrabold text-dtext">
          <Lock size={20} className="text-faint" />
          Entrar em {channel?.name}
        </h2>
        <p className="mt-1 text-[14px] text-muted">Esta call é protegida por senha.</p>
        <input
          autoFocus
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Senha da call"
          className="mt-4 w-full rounded bg-rail px-3 py-2.5 text-[15px] text-dtext placeholder-faint outline-none focus:ring-2 focus:ring-blurple"
        />
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={close}
            className="px-4 py-2 text-[14px] font-semibold text-dtext hover:underline"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="rounded bg-accent px-5 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            Entrar
          </button>
        </div>
      </form>
    </div>
  );
}
