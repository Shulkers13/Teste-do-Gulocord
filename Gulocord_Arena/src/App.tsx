import { useEffect } from "react";
import { useAuth } from "./auth";
import { useAdmin } from "./admin";
import { useStore } from "./store";
import AuthScreen from "./components/AuthScreen";
import AdminPanel from "./components/AdminPanel";
import Sidebar from "./components/Sidebar";
import ChatView from "./components/ChatView";
import CallView from "./components/CallView";
import PasswordModal from "./components/PasswordModal";
import SettingsModal from "./components/SettingsModal";
import UserMenu from "./components/UserMenu";

/** Routes between login, admin panel and the room. Boots the saved session first. */
export default function App() {
  const booted = useAuth((s) => s.booted);
  const boot = useAuth((s) => s.boot);
  const ready = useStore((s) => s.ready);
  const isAdmin = useAdmin((s) => s.authenticated);
  const adminView = useAdmin((s) => s.view);

  useEffect(() => {
    void boot();
  }, [boot]);

  if (!booted || !ready) {
    if (isAdmin && adminView === "panel") return <AdminPanel />;
    return <AuthScreen />;
  }
  if (isAdmin && adminView === "panel") return <AdminPanel />;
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

  return (
    <div className="flex h-full overflow-hidden bg-chat text-dtext">
      <Sidebar />

      {drawer && (
        <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setDrawer(false)} />
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        {view === "call" && connectedVoiceId ? <CallView /> : <ChatView />}
      </main>

      {passwordPromptId && <PasswordModal id={passwordPromptId} />}
      {settingsOpen && <SettingsModal />}
      <UserMenu />

      {toast && (
        <div className="fade-in pointer-events-none fixed left-1/2 top-16 z-[70] -translate-x-1/2 rounded-md bg-tooltip px-4 py-2.5 text-[14px] font-semibold text-dtext shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
