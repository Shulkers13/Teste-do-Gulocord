import { create } from "zustand";
import { emitMedia, emitSignal, fetchIceServers, getSocket } from "./net";
import { screenShareProfile } from "./screenShare";
import { useSettings } from "./settings";

export interface RemotePeer {
  /** Áudio remoto + câmera (quando ligada). */
  stream: MediaStream;
  /** Segundo trilho de vídeo, usado para compartilhamento de tela. */
  screenStream: MediaStream | null;
  cam: boolean;
  screen: boolean;
  /** True while the peer's incoming audio crosses the speaking threshold. */
  speaking: boolean;
  connectionState: RTCPeerConnectionState;
}

interface RtcState {
  remotes: Record<string, RemotePeer>;
  iceReady: boolean;
  set: (patch: Partial<Pick<RtcState, "iceReady">>) => void;
  upsert: (uid: string, patch: Partial<RemotePeer>) => void;
  remove: (uid: string) => void;
  clear: () => void;
}

export const useRtc = create<RtcState>((set) => ({
  remotes: {},
  iceReady: false,
  set: (patch) => set(patch),
  upsert: (uid, patch) =>
    set((s) => ({
      remotes: {
        ...s.remotes,
        [uid]: {
          ...(s.remotes[uid] ?? {
            stream: new MediaStream(),
            screenStream: null,
            cam: false,
            screen: false,
            speaking: false,
            connectionState: "new",
          }),
          ...patch,
        },
      },
    })),
  remove: (uid) =>
    set((s) => {
      const remotes = { ...s.remotes };
      delete remotes[uid];
      return { remotes };
    }),
  clear: () => set({ remotes: {} }),
}));

let iceServers: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
let myUid = "";
let localProvider: () => { mic: MediaStream | null; cam: MediaStream | null; screen: MediaStream | null } = () => ({
  mic: null,
  cam: null,
  screen: null,
});

interface Peer {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  senders: { audio: RTCRtpSender; cam: RTCRtpSender; screen: RTCRtpSender };
  audioTrack: MediaStreamTrack | null;
  videoTracks: MediaStreamTrack[];
  pendingCandidates: RTCIceCandidateInit[];
  iceRestarted: boolean;
}

const peers = new Map<string, Peer>();

export function setLocalProvider(fn: typeof localProvider) {
  localProvider = fn;
  syncLocalTracks();
}

export async function initRtc(uid: string) {
  myUid = uid;
  iceServers = await fetchIceServers();
  useRtc.getState().set({ iceReady: true });
}

function createPeer(uid: string): Peer {
  const pc = new RTCPeerConnection({ iceServers });
  const peer: Peer = {
    pc,
    polite: myUid > uid,
    makingOffer: false,
    ignoreOffer: false,
    // One audio + two video lanes so camera/screen can be swapped without renegotiating.
    senders: {
      audio: pc.addTransceiver("audio", { direction: "sendrecv" }).sender,
      cam: pc.addTransceiver("video", { direction: "sendrecv" }).sender,
      screen: pc.addTransceiver("video", { direction: "sendrecv" }).sender,
    },
    audioTrack: null,
    videoTracks: [],
    pendingCandidates: [],
    iceRestarted: false,
  };

  pc.onnegotiationneeded = async () => {
    try {
      peer.makingOffer = true;
      await pc.setLocalDescription();
      if (pc.localDescription) emitSignal(uid, { description: pc.localDescription.toJSON() });
    } catch (err) {
      console.warn("[rtc] oferta:", err);
    } finally {
      peer.makingOffer = false;
    }
  };

  pc.onicecandidate = ({ candidate }) => {
    if (candidate) emitSignal(uid, { candidate: candidate.toJSON() });
  };

  pc.ontrack = ({ track }) => {
    if (track.kind === "audio") {
      peer.audioTrack = track;
      watchRemoteSpeaking(uid, track);
    } else {
      peer.videoTracks.push(track);
    }
    track.addEventListener("ended", () => {
      if (track.kind === "video") peer.videoTracks = peer.videoTracks.filter((t) => t !== track);
      else stopWatching(uid);
    });
    rebuildRemote(uid, peer);
  };

  pc.onconnectionstatechange = () => {
    useRtc.getState().upsert(uid, { connectionState: pc.connectionState });
    if (pc.connectionState === "failed" && !peer.iceRestarted && typeof pc.restartIce === "function") {
      peer.iceRestarted = true;
      try {
        pc.restartIce();
      } catch (err) {
        console.warn("[rtc] reinício ICE:", err);
      }
      return;
    }
    if (pc.connectionState === "closed") {
      stopWatching(uid);
      useRtc.getState().remove(uid);
    }
  };

  peers.set(uid, peer);
  useRtc.getState().upsert(uid, {
    connectionState: pc.connectionState,
    stream: new MediaStream(),
    screenStream: null,
    cam: false,
    screen: false,
    speaking: false,
  });
  const sync = localProvider();
  void swap(peer.senders.audio, sync.mic?.getAudioTracks()[0] ?? null);
  void swap(peer.senders.cam, sync.cam?.getVideoTracks()[0] ?? null);
  void swapScreen(peer.senders.screen, sync.screen?.getVideoTracks()[0] ?? null);
  emitMedia(uid, { cam: !!sync.cam, screen: !!sync.screen });
  return peer;
}

async function swap(sender: RTCRtpSender, track: MediaStreamTrack | null) {
  try {
    if (sender.track !== track) await sender.replaceTrack(track);
  } catch (err) {
    console.warn("[rtc] replaceTrack:", err);
  }
}

async function applyScreenSenderLimits(sender: RTCRtpSender) {
  const track = sender.track;
  if (!track || track.readyState !== "live") return;
  try {
    const params = sender.getParameters();
    // Encodings may not exist yet while the peer is negotiating.
    if (!params.encodings?.length) return;
    const profile = screenShareProfile(useSettings.getState());
    const { width = profile.width, height = profile.height } = track.getSettings();
    const scale = Math.max(1, width / profile.width, height / profile.height);
    if (params.encodings.every((e) =>
      e.maxBitrate === profile.maxBitrate && e.maxFramerate === profile.fps &&
      (e.scaleResolutionDownBy ?? 1) === scale
    )) return;
    for (const encoding of params.encodings) {
      encoding.maxBitrate = profile.maxBitrate;
      encoding.maxFramerate = profile.fps;
      encoding.scaleResolutionDownBy = scale;
    }
    await sender.setParameters(params);
  } catch {
    // Browser support for encoder controls varies; the capture limits still apply.
  }
}

async function swapScreen(sender: RTCRtpSender, track: MediaStreamTrack | null) {
  await swap(sender, track);
  if (track && sender.track === track) await applyScreenSenderLimits(sender);
}

export function refreshScreenShareSenders() {
  for (const peer of peers.values()) void applyScreenSenderLimits(peer.senders.screen);
}

/**
 * Precreated video transceivers fire `ontrack` immediately even when the peer
 * has no camera/screen on. Keep the tracks attached, but do NOT flip `cam` or
 * `screen` here — those flags come exclusively from `rtc:media`.
 */
function rebuildRemote(uid: string, peer: Peer) {
  const videos = peer.videoTracks.filter((t) => t.readyState === "live");
  const camStream = new MediaStream();
  if (peer.audioTrack) camStream.addTrack(peer.audioTrack);
  if (videos[0]) camStream.addTrack(videos[0]);
  const screenStream = videos[1] ? new MediaStream([videos[1]]) : null;
  useRtc.getState().upsert(uid, {
    stream: camStream,
    screenStream,
  });
}

export function syncLocalTracks() {
  const media = localProvider();
  for (const [uid, peer] of peers) {
    void swap(peer.senders.audio, media.mic?.getAudioTracks()[0] ?? null);
    void swap(peer.senders.cam, media.cam?.getVideoTracks()[0] ?? null);
    void swapScreen(peer.senders.screen, media.screen?.getVideoTracks()[0] ?? null);
    emitMedia(uid, { cam: !!media.cam, screen: !!media.screen });
  }
}

/** Newcomer in a call: create connections; existing members receive the offers. */
export function connectToPeers(uids: string[]) {
  for (const uid of uids) {
    if (uid === myUid || peers.has(uid)) continue;
    createPeer(uid);
  }
}

const speakingTimers = new Map<string, () => void>();

function stopWatching(uid: string) {
  speakingTimers.get(uid)?.();
  speakingTimers.delete(uid);
}

/** Measures the incoming audio track and flips `speaking` when voice is detected. */
function watchRemoteSpeaking(uid: string, track: MediaStreamTrack) {
  stopWatching(uid);
  try {
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(new MediaStream([track]));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    void ctx.resume().catch(() => {});

    const buf = new Float32Array(analyser.fftSize);
    let last = false;
    const id = window.setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const speaking = rms > 0.015;
      if (speaking !== last) {
        last = speaking;
        useRtc.getState().upsert(uid, { speaking });
      }
    }, 100);

    speakingTimers.set(uid, () => {
      window.clearInterval(id);
      void ctx.close().catch(() => {});
    });
  } catch {
    // Sem suporte ao analisador: segue sem indicador remoto.
  }
}

export function dropPeersExcept(uids: string[]) {
  const keep = new Set(uids.filter((u) => u !== myUid));
  for (const [uid, peer] of peers) {
    if (!keep.has(uid)) {
      stopWatching(uid);
      peer.pc.close();
      peers.delete(uid);
      useRtc.getState().remove(uid);
    }
  }
}

export async function handleSignal(from: string, data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) {
  if (!from || from === myUid) return;
  let peer = peers.get(from);
  if (!peer) {
    peer = createPeer(from);
  }
  const pc = peer.pc;

  try {
    if (data.description) {
      const collision =
        data.description.type === "offer" && (peer.makingOffer || pc.signalingState !== "stable");
      peer.ignoreOffer = !peer.polite && collision;
      if (peer.ignoreOffer) return;
      await pc.setRemoteDescription(data.description);
      for (const candidate of peer.pendingCandidates.splice(0)) {
        try {
          await pc.addIceCandidate(candidate);
        } catch (err) {
          if (!peer.ignoreOffer) console.warn("[rtc] ICE candidate pendente:", err);
        }
      }
      if (data.description.type === "offer") {
        await pc.setLocalDescription();
        if (pc.localDescription) emitSignal(from, { description: pc.localDescription.toJSON() });
      }
      void applyScreenSenderLimits(peer.senders.screen);
    } else if (data.candidate) {
      if (!pc.remoteDescription) {
        peer.pendingCandidates.push(data.candidate);
      } else {
        await pc.addIceCandidate(data.candidate);
      }
    }
  } catch (err) {
    if (!peer.ignoreOffer) console.warn("[rtc] sinal:", err);
  }
}

export function handleRemoteMedia(uid: string, media: { cam: boolean; screen: boolean }) {
  if (!uid) return;
  useRtc.getState().upsert(uid, { cam: !!media.cam, screen: !!media.screen });
}

export function closeAllPeers() {
  for (const [uid, peer] of peers) {
    stopWatching(uid);
    peer.pc.close();
  }
  peers.clear();
  useRtc.getState().clear();
}

export function teardownRtc() {
  closeAllPeers();
  myUid = "";
}

export function hasRtcPeer(uid: string) {
  return peers.has(uid);
}

// Bind low-level socket events once per connection (used by realtime.ts).
export function bindRtcSocket() {
  const socket = getSocket();
  if (!socket) return;
  socket.on("rtc:signal", ({ from, data }: { from: string; data: Parameters<typeof handleSignal>[1] }) => {
    void handleSignal(from, data);
  });
  socket.on("rtc:media", ({ from, media }: { from: string; media: { cam: boolean; screen: boolean } }) => {
    handleRemoteMedia(from, media);
  });
  socket.on("voice:speaking", ({ uid, speaking }: { uid: string; speaking: boolean }) => {
    if (!uid || uid === myUid) return;
    useRtc.getState().upsert(uid, { speaking: !!speaking });
  });
}
