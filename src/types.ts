export type Status = "online" | "idle" | "dnd" | "offline";

export interface Member {
  id: string;
  name: string;
  color: string;
  avatar?: string | null;
  status: Status;
  activity?: string;
  isBot?: boolean;
}

export interface Reaction {
  emoji: string;
  count: number;
  byMe: boolean;
}

export interface Attachment {
  kind: "image" | "audio" | "file";
  name: string;
  mime: string;
  size: number;
  /** Data URL so the file can be viewed or downloaded straight from the site. */
  dataUrl?: string;
  /** Remote file URL (e.g. GIFs). Alternative to dataUrl. */
  url?: string;
  /** Audio length in seconds (voice messages / audio files). */
  durationSec?: number;
}

export interface Message {
  id: string;
  authorId: string;
  content: string;
  ts: number;
  attachment?: Attachment;
  reactions?: Reaction[];
  /** "system" draws a centered join/leave marker instead of a normal message. */
  kind?: "text" | "system";
}

export interface TextChannel {
  id: string;
  name: string;
  type: "text";
  topic?: string;
}

export interface VoiceChannel {
  id: string;
  name: string;
  type: "voice";
  password?: string;
  /** Private 1:1 call started from a DM; hidden from the public channel list. */
  private?: boolean;
  peerId?: string;
}

export interface VoiceFlags {
  muted?: boolean;
  deafened?: boolean;
  /** Set by an admin; the person cannot undo it. */
  serverMuted?: boolean;
  serverDeafened?: boolean;
}
