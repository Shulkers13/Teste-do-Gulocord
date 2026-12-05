import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  LockKeyhole,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UsersRound,
  Volume2,
} from "lucide-react";
import { useAuth } from "../auth";
import { ADMIN_USER_ID, useAdmin } from "../admin";
import { useStore } from "../store";
import Logo from "./Logo";

type Tab = "users" | "channels";

const inputClass =
  "w-full rounded-md border border-active bg-input px-3 py-2.5 text-[14px] text-dtext placeholder-faint outline-none transition-colors focus:border-accent";

function NavButton({
  active,
  icon: Icon,
  label,
  count,
  onClick,
}: {
  active: boolean;
  icon: typeof UsersRound;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-[14px] font-semibold transition-colors ${
        active ? "bg-active text-dtext" : "text-muted hover:bg-hover hover:text-dtext"
      }`}
    >
      <Icon size={18} className={active ? "text-accent" : "text-faint"} />
      <span className="flex-1">{label}</span>
      <span className="text-[12px] font-medium text-faint">{count}</span>
    </button>
  );
}

export default function AdminPanel() {
  const allUsers = useAuth((s) => s.users);
  const removeUser = useAuth((s) => s.removeUser);
  const logoutUser = useAuth((s) => s.logout);
  const enterAsAdmin = useAuth((s) => s.enterAsAdmin);
  const logoutAdmin = useAdmin((s) => s.logout);
  const setAdminView = useAdmin((s) => s.setView);
  // The reserved admin account is internal and cannot be deleted.
  const users = allUsers.filter((u) => u.id !== ADMIN_USER_ID);

  const enterRoom = () => {
    enterAsAdmin();
    setAdminView("room");
  };
  const allChannels = useStore((s) => s.voiceChannels);
  // Private 1:1 calls are personal and never listed in the admin panel.
  const channels = allChannels.filter((c) => !c.private);
  const addChannel = useStore((s) => s.addVoiceChannel);
  const createServerChannel = useStore((s) => s.createServerChannel);
  const removeChannel = useStore((s) => s.removeVoiceChannel);
  const serverOnline = useStore((s) => s.serverOnline);
  const resetSession = useStore((s) => s.resetSession);

  const [tab, setTab] = useState<Tab>("users");
  const [search, setSearch] = useState("");
  const [channelName, setChannelName] = useState("");
  const [channelPassword, setChannelPassword] = useState("");
  const [formError, setFormError] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const visibleUsers = users
    .filter((u) => u.name.toLowerCase().includes(search.toLowerCase().trim()))
    .sort((a, b) => b.createdAt - a.createdAt);

  const exitAdmin = () => {
    resetSession();
    logoutUser();
    logoutAdmin();
  };

  const switchTab = (next: Tab) => {
    setTab(next);
    setConfirmId(null);
    setFormError("");
  };

  const createChannel = async (e: FormEvent) => {
    e.preventDefault();
    if (!channelName.trim()) {
      setFormError("Digite um nome para o canal.");
      return;
    }
    const result = serverOnline
      ? await createServerChannel(channelName, channelPassword)
      : { ok: !!addChannel(channelName, channelPassword), error: "Já existe um canal com esse nome." };
    if (!result.ok) {
      setFormError(result.error || "Não foi possível criar o canal.");
      return;
    }
    setChannelName("");
    setChannelPassword("");
    setFormError("");
  };

  return (
    <div className="flex h-full overflow-hidden bg-chat text-dtext">
      <aside className="hidden w-[254px] shrink-0 flex-col border-r border-rail bg-side md:flex">
        <div className="px-5 pt-6">
          <Logo />
          <div className="mt-7 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.15em] text-faint">
            <ShieldCheck size={15} className="text-accent" />
            Administração
          </div>
        </div>
        <nav className="mt-4 space-y-1 px-3" aria-label="Painel administrativo">
          <NavButton
            active={tab === "users"}
            icon={UsersRound}
            label="Contas"
            count={users.length}
            onClick={() => switchTab("users")}
          />
          <NavButton
            active={tab === "channels"}
            icon={Volume2}
            label="Canais de voz"
            count={channels.length}
            onClick={() => switchTab("channels")}
          />
        </nav>
        <div className="mt-auto border-t border-rail px-5 pb-6 pt-5">
          <button
            onClick={enterRoom}
            className="mb-4 flex w-full items-center justify-center gap-2 rounded-md bg-accent px-3 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            <ArrowRight size={17} />
            Entrar na sala
          </button>
          <p className="text-[12px] leading-relaxed text-faint">
            Na sala, clique com o botão direito em uma pessoa para usar as funções de admin.
          </p>
          <button
            onClick={exitAdmin}
            className="mt-5 flex w-full items-center gap-2 rounded-md px-2 py-2 text-[14px] font-semibold text-muted transition-colors hover:bg-hover hover:text-dtext"
          >
            <LogOut size={17} />
            Sair do painel
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-rail px-5 sm:px-8">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-muted">
            <ShieldCheck size={16} className="text-accent" />
            Painel administrativo
          </div>
          <div className="flex items-center gap-4 md:hidden">
            <button
              onClick={enterRoom}
              className="flex items-center gap-1.5 text-[13px] font-semibold text-accent"
            >
              Sala <ArrowRight size={16} />
            </button>
            <button
              onClick={exitAdmin}
              className="flex items-center gap-2 text-[13px] font-semibold text-muted transition-colors hover:text-dtext"
            >
              Sair <LogOut size={16} />
            </button>
          </div>
          <span className="hidden items-center gap-2 text-[12px] text-faint md:flex">
            <span className="h-2 w-2 rounded-full bg-accent" />
            Sessão local
          </span>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[940px] px-5 pb-16 pt-9 sm:px-10 sm:pt-12">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-accent">
              GULOCORD / ADMINISTRAÇÃO
            </p>
            <h1 className="mt-2 font-display text-[30px] font-extrabold tracking-tight text-dtext sm:text-[36px]">
              {tab === "users" ? "Contas da comunidade" : "Canais de voz"}
            </h1>
            <p className="mt-1 max-w-xl text-[14px] leading-relaxed text-muted">
              {tab === "users"
                ? "Gerencie as contas criadas neste navegador. Novos usuários aparecem aqui após o primeiro login."
                : "Organize as calls disponíveis na sala. Suas alterações ficam salvas neste navegador."}
            </p>

            <div className="mt-7 flex gap-2 md:hidden">
              <NavButton
                active={tab === "users"}
                icon={UsersRound}
                label="Contas"
                count={users.length}
                onClick={() => switchTab("users")}
              />
              <NavButton
                active={tab === "channels"}
                icon={Volume2}
                label="Canais"
                count={channels.length}
                onClick={() => switchTab("channels")}
              />
            </div>

            {tab === "users" ? (
              <section className="mt-9">
                <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                  <div>
                    <h2 className="font-display text-[17px] font-bold text-dtext">Pessoas cadastradas</h2>
                    <p className="mt-0.5 text-[12px] text-faint">
                      {users.length} {users.length === 1 ? "conta registrada" : "contas registradas"}
                    </p>
                  </div>
                  <div className="relative w-full sm:w-[260px]">
                    <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Buscar conta"
                      aria-label="Buscar conta"
                      className={`${inputClass} pl-10`}
                    />
                  </div>
                </div>

                <div className="mt-5 border-t border-active">
                  {visibleUsers.length === 0 ? (
                    <p className="py-10 text-[14px] text-muted">
                      {users.length === 0
                        ? "Nenhuma conta criada neste navegador ainda."
                        : "Nenhuma conta encontrada para esta busca."}
                    </p>
                  ) : (
                    visibleUsers.map((user) => (
                      <div key={user.id} className="border-b border-active/60 py-4">
                        <div className="flex items-center gap-3">
                          <span
                            className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full font-display text-[17px] font-bold text-white"
                            style={{ backgroundColor: user.color }}
                          >
                            {user.avatar ? (
                              <img src={user.avatar} alt="" className="h-full w-full object-cover" />
                            ) : (
                              user.name.charAt(0).toUpperCase()
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-bold text-dtext">{user.name}</p>
                            <p className="text-[12px] text-faint">
                              Criada em {new Date(user.createdAt).toLocaleDateString("pt-BR")}
                            </p>
                          </div>
                          <button
                            onClick={() => setConfirmId(confirmId === user.id ? null : user.id)}
                            aria-label={`Excluir conta de ${user.name}`}
                            className="flex shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-[13px] font-semibold text-muted transition-colors hover:bg-dnd/15 hover:text-dnd"
                          >
                            <Trash2 size={16} />
                            <span className="hidden sm:inline">Excluir</span>
                          </button>
                        </div>
                        {confirmId === user.id && (
                          <div className="fade-in mt-3 flex flex-wrap items-center gap-3 rounded-md bg-dnd/10 px-3 py-2.5 text-[13px] text-dtext">
                            <span className="flex-1">Excluir a conta de {user.name} deste navegador?</span>
                            <button onClick={() => setConfirmId(null)} className="font-semibold text-muted hover:text-dtext">
                              Cancelar
                            </button>
                            <button
                              onClick={() => {
                                removeUser(user.id);
                                setConfirmId(null);
                              }}
                              className="rounded-md bg-dnd px-3 py-1.5 font-semibold text-white hover:opacity-90"
                            >
                              Excluir conta
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </section>
            ) : (
              <section className="mt-9">
                <h2 className="font-display text-[17px] font-bold text-dtext">Adicionar canal</h2>
                <p className="mt-0.5 text-[12px] text-faint">A senha da call é opcional.</p>
                <form onSubmit={createChannel} className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input
                    value={channelName}
                    onChange={(e) => {
                      setChannelName(e.target.value);
                      setFormError("");
                    }}
                    maxLength={32}
                    placeholder="Nome do canal"
                    aria-label="Nome do canal"
                    className={`${inputClass} sm:flex-[1.2]`}
                  />
                  <input
                    type="password"
                    value={channelPassword}
                    onChange={(e) => setChannelPassword(e.target.value)}
                    placeholder="Senha opcional"
                    aria-label="Senha opcional do canal"
                    className={`${inputClass} sm:flex-1`}
                  />
                  <button
                    type="submit"
                    className="flex items-center justify-center gap-2 rounded-md bg-accent px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover"
                  >
                    <Plus size={18} />
                    Criar canal
                  </button>
                </form>
                {formError && <p className="mt-2 text-[13px] text-dnd" role="alert">{formError}</p>}

                <div className="mt-10 flex items-end justify-between">
                  <div>
                    <h2 className="font-display text-[17px] font-bold text-dtext">Canais disponíveis</h2>
                    <p className="mt-0.5 text-[12px] text-faint">
                      {channels.length} {channels.length === 1 ? "canal" : "canais"} na sala
                    </p>
                  </div>
                </div>

                <div className="mt-5 border-t border-active">
                  {channels.length === 0 ? (
                    <p className="py-10 text-[14px] text-muted">Nenhum canal criado. Adicione uma call acima.</p>
                  ) : (
                    channels.map((ch) => (
                      <div key={ch.id} className="border-b border-active/60 py-4">
                        <div className="flex items-center gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-accent/15 text-accent">
                            <Volume2 size={20} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-bold text-dtext">{ch.name}</p>
                            <p className="flex items-center gap-1 text-[12px] text-faint">
                              {ch.password ? <><LockKeyhole size={12} /> Protegido por senha</> : "Sem senha"}
                            </p>
                          </div>
                          <button
                            onClick={() => setConfirmId(confirmId === ch.id ? null : ch.id)}
                            aria-label={`Excluir canal ${ch.name}`}
                            className="flex shrink-0 items-center gap-2 rounded-md px-2.5 py-2 text-[13px] font-semibold text-muted transition-colors hover:bg-dnd/15 hover:text-dnd"
                          >
                            <Trash2 size={16} />
                            <span className="hidden sm:inline">Excluir</span>
                          </button>
                        </div>
                        {confirmId === ch.id && (
                          <div className="fade-in mt-3 flex flex-wrap items-center gap-3 rounded-md bg-dnd/10 px-3 py-2.5 text-[13px] text-dtext">
                            <span className="flex-1">Excluir o canal {ch.name}?</span>
                            <button onClick={() => setConfirmId(null)} className="font-semibold text-muted hover:text-dtext">
                              Cancelar
                            </button>
                            <button
                              onClick={() => {
                                removeChannel(ch.id);
                                setConfirmId(null);
                              }}
                              className="rounded-md bg-dnd px-3 py-1.5 font-semibold text-white hover:opacity-90"
                            >
                              Excluir canal
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
                <p className="mt-6 flex items-center gap-2 text-[12px] text-faint">
                  <ArrowRight size={14} />
                  Os canais criados aqui também aparecem no chat.
                </p>
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}