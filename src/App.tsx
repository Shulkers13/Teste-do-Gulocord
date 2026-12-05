import { useEffect } from "react";
import { useAuth, useMe, useSessionToken } from "./auth";
import { ADMIN_PASSWORD, useAdmin } from "./admin";
import { useStore } from "./store";
import { useNet } from "./net";
import { bootstrapRealtime } from "./realtime";
import { closeAllPeers } from "./rtc";
import { bindSoundEffects } from "./sounds";
import CallAudio from "./components/CallAudio";
import PrivateChat from "./components/PrivateChat";
import IncomingCall from "./components/IncomingCall";
import DmInbox from "./components/DmInbox";
import AuthScreen from "./components/AuthScreen";
import AdminPanel from "./components/AdminPanel";
import Sidebar from "./components/Sidebar";
import ChatView from "./components/ChatView";
import CallView from "./components/CallView";
import PasswordModal from "./components/PasswordModal";
import SettingsModal from "./components/SettingsModal";
import UserMenu from "./components/UserMenu";

/** Routes local users and the separate, temporary admin session. */
export default function App() {
  const isAdmin = useAdmin((s) => s.authenticated);
  const adminView = useAdmin((s) => s.view);
  const sessionUserId = useAuth((s) => s.sessionUserId);
  useEffect(bindSoundEffects, []);
  if (isAdmin && (adminView === "panel" || !sessionUserId)) return <AdminPanel />;
  if (!sessionUserId) return <AuthScreen />;
  return <Workspace />;
}

function Workspace() {
  const view = useStore((s) => s.view);
  const connectedVoiceId = useStore((s) => s.connectedVoiceId);
  const passwordPromptId = useStore((s) => s.passwordPromptId);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const drawer = useStore((s) => s.drawer);
  const setDrawer = useStore((s) => s.setDrawer);
  const toast = useStore((s) => s.toast);
  const me = useMe();
  const sessionUserId = useAuth((s) => s.sessionUserId);
  const hydrateLocalDms = useStore((s) => s.hydrateLocalDms);
  const isAdmin = useAdmin((s) => s.authenticated);
  const netUrl = useNet((s) => s.url);
  const netEpoch = useNet((s) => s.epoch);
  const token = useSessionToken();

  // Connects to the Node/Socket.IO server (Render) with the profile session token.
  // Photo changes are synced with "profile:update", so they don't reconnect the socket.
  useEffect(() => {
    const stop = bootstrapRealtime(me, isAdmin ? ADMIN_PASSWORD : undefined, token);
    hydrateLocalDms();
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.name, sessionUserId, isAdmin, token, netUrl, netEpoch]);

  useEffect(() => {
    if (!connectedVoiceId) closeAllPeers();
  }, [connectedVoiceId]);

  return (
    <div className="flex h-full overflow-hidden bg-chat text-dtext">
      <Sidebar />

      {drawer && (
        <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setDrawer(false)} />
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        {view === "call" && connectedVoiceId ? <CallView /> : <ChatView />}
      </main>

      <CallAudio />
      <UserMenu />
      <DmInbox />
      <PrivateChat />
      <IncomingCall />

      {passwordPromptId && <PasswordModal id={passwordPromptId} />}
      {settingsOpen && <SettingsModal />}

      {toast && (
        <div className="fade-in pointer-events-none fixed left-1/2 top-16 z-[70] -translate-x-1/2 rounded-md bg-tooltip px-4 py-2.5 text-[14px] font-semibold text-dtext shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
