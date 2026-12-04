import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Bell, BellOff, Camera, Clapperboard, Plug, Server, Settings, Trash2, Unplug, X } from "lucide-react";
import { useAuth, useMe } from "../auth";
import PasswordSection from "./PasswordSection";
import { useStore } from "../store";
import { useNet, setServerUrl, fetchHealth } from "../net";
import { disconnectRealtime } from "../realtime";
import { useRoster } from "../hooks";
import { ACCENTS, useSettings, type NoiseMode, type TextSize, type Theme } from "../settings";
import { playSound, unlockSoundEffects } from "../sounds";
import { fileToAvatar } from "../utils/avatar";
import Avatar from "./Avatar";
import { ScreenShareOptions } from "./ScreenShareControls";

const THEMES: { id: Theme; label: string; swatch: string }[] = [
  { id: "auto", label: "Automático", swatch: "linear-gradient(135deg, #f2f3f5 50%, #1e1f22 50%)" },
  { id: "dark", label: "Escuro", swatch: "#1e1f22" },
  { id: "light", label: "Claro", swatch: "#ffffff" },
  { id: "black", label: "Preto", swatch: "#000000" },
  { id: "gulocord", label: "Gulocord", swatch: "#1d1731" },
];

const SIZES: { id: TextSize; label: string }[] = [
  { id: "small", label: "Pequeno" },
  { id: "normal", label: "Normal" },
  { id: "large", label: "Grande" },
];

const NOISE_LABEL: Record<NoiseMode, string> = { off: "Desligado", padrao: "Padrão", forte: "Forte" };
const NEXT_NOISE: Record<NoiseMode, NoiseMode> = { off: "padrao", padrao: "forte", forte: "off" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2.5 text-[12px] font-bold uppercase tracking-wide text-faint">{title}</h3>
      {children}
    </section>
  );
}

function Chip({
  active = false,
  onClick,
  className = "",
  children,
}: {
  active?: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  // Só aplica fundo/cor padrão se o botão não definir os seus próprios.
  const hasBg = /(^|\s)bg-/.test(className);
  const hasText = /(^|\s)text-(white|dtext|muted)/.test(className);
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-center gap-2 rounded-md px-3 py-2 text-[14px] font-semibold transition-colors ${
        hasBg ? "" : "bg-input hover:bg-hover"
      } ${hasText ? "" : "text-dtext"} ${active ? "ring-2 ring-accent" : ""} ${className}`}
    >
      {children}
    </button>
  );
}

const selectCls =
  "w-full appearance-none rounded-md bg-input px-3 py-2.5 text-[14px] text-dtext outline-none focus:ring-2 focus:ring-accent";

export default function SettingsModal() {
  const me = useMe();
  const logout = useAuth((s) => s.logout);
  const setAuthAvatar = useAuth((s) => s.setAvatar);
  const setSettingsOpen = useStore((s) => s.setSettingsOpen);
  const showToast = useStore((s) => s.showToast);
  const resetSession = useStore((s) => s.resetSession);
  const startPreview = useStore((s) => s.startPreview);
  const stopPreview = useStore((s) => s.stopPreview);
  const restartMic = useStore((s) => s.restartMic);
  const applyLive = useStore((s) => s.applyLive);
  const micLevel = useStore((s) => s.micLevel);
  const micStream = useStore((s) => s.micStream);
  const connectedVoiceId = useStore((s) => s.connectedVoiceId);
  const voiceUsers = useStore((s) => s.voiceUsers);
  const { byId } = useRoster();

  const prefs = useSettings();
  const { update } = prefs;

  const netUrl = useNet((s) => s.url);
  const netStatus = useNet((s) => s.status);
  const netError = useNet((s) => s.error);
  const [urlInput, setUrlInput] = useState(netUrl);
  const [health, setHealth] = useState<{ persistent: boolean; turnConfigured: boolean; connections: number; dynamicCalls?: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => setUrlInput(netUrl), [netUrl]);
  useEffect(() => {
    if (netStatus !== "online") {
      setHealth(null);
      return;
    }
    let alive = true;
    fetchHealth()
      .then((h) => alive && setHealth({ persistent: h.persistent, turnConfigured: h.turnConfigured, connections: h.connections, dynamicCalls: h.dynamicCalls }))
      .catch(() => alive && setHealth(null));
    return () => {
      alive = false;
    };
  }, [netStatus]);

  // Liga o microfone enquanto o painel estiver aberto (medidor e "ouvir microfone").
  useEffect(() => {
    startPreview();
    return () => stopPreview();
  }, [startPreview, stopPreview]);

  // Lista dispositivos; os nomes só aparecem depois que o microfone recebe permissão.
  useEffect(() => {
    let alive = true;
    const load = () =>
      navigator.mediaDevices
        ?.enumerateDevices()
        .then((d) => alive && setDevices(d))
        .catch(() => {});
    load();
    navigator.mediaDevices?.addEventListener?.("devicechange", load);
    return () => {
      alive = false;
      navigator.mediaDevices?.removeEventListener?.("devicechange", load);
    };
  }, [micStream]);

  const inputs = devices.filter(
    (d) => d.kind === "audioinput" && d.deviceId && !["default", "communications"].includes(d.deviceId)
  );
  const outputs = devices.filter(
    (d) => d.kind === "audiooutput" && d.deviceId && !["default", "communications"].includes(d.deviceId)
  );

  const others = connectedVoiceId
    ? (voiceUsers[connectedVoiceId] ?? []).filter((id) => id !== "me")
    : [];

  const aggrLabel = prefs.noiseAggr > 66 ? "Agressivo" : prefs.noiseAggr > 33 ? "Médio" : "Suave";

  const close = () => setSettingsOpen(false);

  const onAvatar = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setAuthAvatar(await fileToAvatar(file));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Não foi possível carregar essa imagem.");
    }
  };

  const setInput = (id: string) => {
    update({ inputId: id });
    void restartMic();
  };

  const setNoise = (mode: NoiseMode) => {
    update({ noiseMode: mode });
    void restartMic();
  };

  const setListen = (on: boolean) => {
    update({ listenMic: on });
    applyLive();
  };

  return (
    <div
      className="fade-in fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div className="pop-in flex max-h-[92vh] w-full max-w-[440px] flex-col overflow-hidden rounded-lg bg-chat shadow-2xl">
        {/* Cabeçalho */}
        <div className="flex shrink-0 items-center justify-between px-5 pt-5">
          <h2 className="flex items-center gap-2 font-display text-[20px] font-extrabold text-dtext">
            <Settings size={20} className="text-muted" />
            Configurações
          </h2>
          <button
            onClick={close}
            aria-label="Fechar configurações"
            className="flex h-8 w-8 items-center justify-center rounded-md bg-accent text-white transition-colors hover:bg-accent-hover"
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          {/* Servidor / chamadas */}
          <Section title="Servidor e chamadas">
            <div className="flex items-center gap-2 text-[13px]">
              <span
                className={`h-2 w-2 rounded-full ${
                  netStatus === "online"
                    ? "bg-online"
                    : netStatus === "connecting"
                      ? "bg-idle"
                      : netStatus === "error"
                        ? "bg-dnd"
                        : "bg-faint"
                }`}
              />
              <span className="font-semibold text-dtext">
                {netStatus === "online"
                  ? "Conectado"
                  : netStatus === "connecting"
                    ? "Conectando…"
                    : netStatus === "error"
                      ? "Falha na conexão"
                      : "Modo local (sem servidor)"}
              </span>
            </div>

            <div className="mt-2 flex gap-2">
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://sua-api.onrender.com"
                aria-label="URL do servidor"
                className="min-w-0 flex-1 rounded-md bg-input px-3 py-2 text-[13px] text-dtext placeholder-faint outline-none focus:ring-2 focus:ring-accent"
              />
              <button
                type="button"
                onClick={() => {
                  setServerUrl(urlInput);
                  useNet.getState().set({ epoch: useNet.getState().epoch + 1 });
                  showToast(urlInput.trim() ? "Conectando ao servidor…" : "Modo local ativado");
                }}
                className="flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3 py-2 text-[13px] font-semibold text-white hover:bg-accent-hover"
              >
                <Plug size={14} /> Conectar
              </button>
            </div>
            {netStatus === "online" && (
              <button
                type="button"
                onClick={() => {
                  disconnectRealtime();
                  showToast("Desconectado do servidor.");
                }}
                className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-semibold text-muted hover:text-dtext"
              >
                <Unplug size={13} /> Desconectar
              </button>
            )}
            {netError && <p className="mt-1.5 text-[12px] text-dnd">{netError}</p>}

            {health && (
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-faint">
                <span className="inline-flex items-center gap-1">
                  <Server size={12} />
                  Neon: {health.persistent ? "conectado" : "memória (some ao reiniciar)"}
                </span>
                <span className={health.turnConfigured ? "text-online" : "text-idle"}>
                  TURN: {health.turnConfigured ? "configurado" : "só STUN"}
                </span>
                <span>{health.connections} online</span>
                <span>{health.dynamicCalls ?? 0} calls temporárias</span>
              </p>
            )}

            <p className="mt-2 text-[12px] leading-snug text-faint">
              Cole a URL do backend no Render. Sem servidor, o app funciona só neste navegador.
              Voz e vídeo usam WebRTC com o TURN configurado no servidor.
            </p>
          </Section>

          <Section title="Transmissão de tela">
            <ScreenShareOptions />
            <p className="mt-2 text-[12px] text-muted">
              As preferências são salvas neste navegador e podem ser ajustadas durante o compartilhamento.
            </p>
          </Section>

          {/* Tema */}
          <Section title="Tema">
            <div className="grid grid-cols-3 gap-2">
              {THEMES.map((t) => (
                <Chip key={t.id} active={prefs.theme === t.id} onClick={() => update({ theme: t.id })}>
                  <span className="h-3.5 w-3.5 shrink-0 rounded-sm border border-faint" style={{ background: t.swatch }} />
                  {t.label}
                </Chip>
              ))}
            </div>
          </Section>

          {/* Cor de destaque */}
          <Section title="Cor de destaque">
            <div className="flex flex-wrap items-center gap-2.5">
              <Chip active={prefs.accent === null} onClick={() => update({ accent: null })}>
                Padrão do tema
              </Chip>
              {ACCENTS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => update({ accent: c })}
                  aria-label={`Cor ${c}`}
                  className={`h-8 w-8 rounded-full transition-transform hover:scale-110 ${
                    prefs.accent === c ? "ring-2 ring-white ring-offset-2 ring-offset-chat" : ""
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </Section>

          {/* Tamanho do texto */}
          <Section title="Tamanho do texto">
            <div className="grid grid-cols-3 gap-2">
              {SIZES.map((s) => (
                <Chip key={s.id} active={prefs.textSize === s.id} onClick={() => update({ textSize: s.id })}>
                  {s.label}
                </Chip>
              ))}
            </div>
          </Section>

          {/* Conta e segurança */}
          <Section title="Conta e segurança">
            <PasswordSection />
          </Section>

          {/* Perfil */}
          <Section title="Perfil">
            <div className="flex flex-wrap items-center gap-2">
              <Chip onClick={() => fileRef.current?.click()} className="bg-accent text-white hover:bg-accent-hover">
                <Camera size={16} />
                Trocar foto
              </Chip>
              {prefs.avatar && (
                <Chip onClick={() => setAuthAvatar(null)}>
                  <Trash2 size={15} />
                  Remover
                </Chip>
              )}
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onAvatar} />
            </div>
          </Section>

          {/* Foto animada ao falar */}
          <Section title="Foto animada ao falar">
            <Chip
              active={prefs.animatedSpeak}
              onClick={() => update({ animatedSpeak: !prefs.animatedSpeak })}
              className="w-full bg-accent text-white hover:bg-accent-hover"
            >
              <Clapperboard size={16} />
              Foto animada: {prefs.animatedSpeak ? "ligada" : "desligada"}
            </Chip>
          </Section>

          {/* Efeitos sonoros */}
          <Section title="Efeitos sonoros">
            <div className="flex flex-wrap gap-2">
              <Chip
                onClick={() => {
                  update({ sounds: !prefs.sounds });
                  if (!prefs.sounds) unlockSoundEffects();
                }}
                className="flex-1 bg-accent text-white hover:bg-accent-hover"
              >
                {prefs.sounds ? <Bell size={16} /> : <BellOff size={16} />}
                Sons: {prefs.sounds ? "ligados" : "desligados"}
              </Chip>
              <button
                type="button"
                disabled={!prefs.sounds}
                onClick={() => {
                  unlockSoundEffects();
                  playSound("message");
                }}
                className="rounded-md bg-input px-3 py-2 text-sm font-semibold text-dtext hover:bg-hover disabled:opacity-50"
              >
                Testar som
              </button>
            </div>
            <p className="mt-2 text-[12px] text-muted">Toques de chamadas privadas e avisos de novas mensagens no geral e nas DMs.</p>
          </Section>

          {/* Saída de áudio */}
          <Section title="Saída de áudio">
            <select
              value={prefs.outputId}
              onChange={(e) => {
                update({ outputId: e.target.value });
                applyLive();
              }}
              className={selectCls}
            >
              <option value="">Padrão do sistema</option>
              {outputs.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Dispositivo ${i + 1}`}
                </option>
              ))}
            </select>
          </Section>

          {/* Entrada de áudio */}
          <Section title="Entrada de áudio (microfone)">
            <select value={prefs.inputId} onChange={(e) => setInput(e.target.value)} className={selectCls}>
              <option value="">Padrão do sistema</option>
              {inputs.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Microfone ${i + 1}`}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[12px] text-faint">Selecione o microfone a ser usado</p>
          </Section>

          {/* Supressor de ruído */}
          <Section title="Supressor de ruído">
            <div className="flex items-center justify-between">
              <span className="text-[14px] text-dtext">
                Ruído: <strong>{NOISE_LABEL[prefs.noiseMode]}</strong>
              </span>
              <button
                type="button"
                onClick={() => setNoise(NEXT_NOISE[prefs.noiseMode])}
                className="rounded-md bg-accent px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                Alternar
              </button>
            </div>

            <div className="mt-3 h-2 overflow-hidden rounded-full bg-rail">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-75"
                style={{ width: `${Math.min(100, micLevel * 100)}%` }}
              />
            </div>

            <div className="mt-4 flex justify-between text-[13px] text-muted">
              <span>Modo (Forte)</span>
              <span>{aggrLabel}</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={prefs.noiseAggr}
              onChange={(e) => {
                update({ noiseAggr: Number(e.target.value) });
                applyLive();
              }}
              className="mt-1 w-full accent-accent"
            />

            <div className="mt-3 flex justify-between text-[13px] text-muted">
              <span>Sensibilidade (Forte)</span>
              <span>{prefs.noiseSens}</span>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              value={prefs.noiseSens}
              onChange={(e) => {
                update({ noiseSens: Number(e.target.value) });
                applyLive();
              }}
              className="mt-1 w-full accent-accent"
            />

            <p className="mt-3 text-[12px] leading-snug text-faint">
              Desligado=sem processo · Padrão=filtro nativo · Forte=compressor+portão
            </p>

            <label className="mt-4 flex cursor-pointer items-center gap-2 text-[14px] text-dtext">
              <input
                type="checkbox"
                checked={prefs.listenMic}
                onChange={(e) => setListen(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
              Ouvir seu microfone
            </label>
            <p className="mt-1 text-[12px] text-faint">Use fones de ouvido para evitar eco.</p>
          </Section>

          {/* Volume das pessoas */}
          <Section title="Volume das pessoas">
            <p className="mb-3 text-[12px] text-faint">
              Ajuste o volume de cada pessoa na sua call (só você ouve diferente).
            </p>
            {others.length === 0 ? (
              <p className="text-[14px] text-muted">Ninguém na sua call no momento</p>
            ) : (
              others.map((id) => {
                const m = byId.get(id);
                const v = prefs.volumes[id] ?? 100;
                return (
                  <div key={id} className="mb-2.5 flex items-center gap-3">
                    <span className="w-28 truncate text-[14px] text-dtext">{m?.name ?? id}</span>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      value={v}
                      onChange={(e) => update({ volumes: { ...prefs.volumes, [id]: Number(e.target.value) } })}
                      className="flex-1 accent-accent"
                    />
                    <span className="w-12 text-right text-[13px] text-muted">{v}%</span>
                  </div>
                );
              })
            )}
          </Section>
        </div>

        {/* Rodapé */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-rail px-5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar member={me} size={32} />
            <span className="truncate text-[14px] font-semibold text-dtext">{me.name}</span>
          </div>
          <button
            onClick={() => {
              resetSession();
              logout();
            }}
            className="shrink-0 rounded-md bg-dnd px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#d93639]"
          >
            Sair da conta
          </button>
        </div>
      </div>
    </div>
  );
}
