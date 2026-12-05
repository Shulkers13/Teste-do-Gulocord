import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_SCREEN_SHARE, type ScreenSharePreferences } from "./screenShare";

export type Theme = "auto" | "dark" | "light" | "black" | "gulocord";
export type TextSize = "small" | "normal" | "large";
export type NoiseMode = "off" | "padrao" | "forte";

export interface Prefs extends ScreenSharePreferences {
  theme: Theme;
  accent: string | null;
  textSize: TextSize;
  avatar: string | null;
  animatedSpeak: boolean;
  sounds: boolean;
  inputId: string;
  outputId: string;
  noiseMode: NoiseMode;
  noiseAggr: number; // 0-100
  noiseSens: number; // 0-10
  listenMic: boolean;
  volumes: Record<string, number>; // memberId -> 0-200 (%)
}

export const ACCENT_DEFAULT = "#23a55a";
export const ACCENTS = ["#5865f2", "#9b59b6", "#eb459e", "#23a55a", "#e67e22", "#ed4245", "#3498db"];

interface SettingsState extends Prefs {
  update: (patch: Partial<Prefs>) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      theme: "auto",
      accent: null,
      textSize: "normal",
      avatar: null,
      animatedSpeak: true,
      sounds: true,
      ...DEFAULT_SCREEN_SHARE,
      inputId: "",
      outputId: "",
      noiseMode: "off",
      noiseAggr: 100,
      noiseSens: 10,
      listenMic: false,
      volumes: {},
      update: (patch) => set(patch),
    }),
    {
      name: "gulocord-settings",
      version: 2,
      migrate: (persisted) => ({ ...(persisted as object), animatedSpeak: true }),
    }
  )
);

/** Aplica tema, tamanho do texto e cor de destaque no <html>. */
export function applyAppearance(p: Prefs) {
  const root = document.documentElement;
  const systemLight = window.matchMedia("(prefers-color-scheme: light)").matches;
  const resolved = p.theme === "auto" ? (systemLight ? "light" : "dark") : p.theme;
  root.dataset.theme = resolved;
  root.dataset.size = p.textSize;
  const accent = p.accent ?? ACCENT_DEFAULT;
  root.style.setProperty("--color-accent", accent);
  root.style.setProperty("--color-accent-hover", `color-mix(in srgb, ${accent} 82%, black)`);
}

useSettings.subscribe((s) => applyAppearance(s));
applyAppearance(useSettings.getState());
window
  .matchMedia("(prefers-color-scheme: light)")
  .addEventListener("change", () => applyAppearance(useSettings.getState()));
