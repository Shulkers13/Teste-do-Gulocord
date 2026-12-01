import type { Member, TextChannel, VoiceChannel } from "./types";

/** The logged-in account replaces this placeholder via useMe(). */
export const ME: Member = { id: "me", name: "Você", color: "#5865f2", status: "online" };

export const TEXT_CHANNELS: TextChannel[] = [
  { id: "geral", name: "geral", type: "text", topic: "Papo livre da sala" },
];

export const VOICE_CHANNELS: VoiceChannel[] = [
  { id: "voz-1", name: "Voz 1", type: "voice" },
  { id: "voz-2", name: "Voz 2", type: "voice" },
  { id: "voz-3", name: "Voz 3", type: "voice" },
];
