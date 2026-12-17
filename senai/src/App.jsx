import { useEffect, useRef, useState } from "react";
import { supabase } from "./supabaseClient";
import Login from "./Login";
import Chat from "./Chat";
import Sidebar from "./Sidebar";

function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const sidebarRef = useRef(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
      }
    );

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  if (loading) {
    return <div className="min-h-screen bg-bg" />;
  }

  if (!session) {
    return <Login />;
  }

  return (
    <div className="min-h-screen flex bg-bg animate-fade-in">
      <Sidebar
        ref={sidebarRef}
        activeSessionId={activeSessionId}
        onSelectSession={setActiveSessionId}
        onNewChat={() => setActiveSessionId(null)}
        onSessionDeleted={(id) => {
          // If the open chat was deleted, go back to a fresh chat
          if (id === activeSessionId) setActiveSessionId(null);
        }}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-3">
            <button
              className="md:hidden text-text-dim hover:text-text"
              onClick={() => setSidebarOpen(true)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <span className="inline-flex items-center gap-2.5 font-display font-semibold text-2xl">
              <span className="relative flex w-2 h-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75" />
                <span className="relative inline-flex rounded-full w-2 h-2 bg-accent" />
              </span>
              SEN
            </span>
          </div>
          <button
            className="border border-border text-text-dim rounded-lg px-3.5 py-1.5 text-sm hover:border-accent-dim hover:text-text hover:scale-[1.03] active:scale-[0.97] transition-all"
            onClick={() => supabase.auth.signOut()}
          >
            Log out
          </button>
        </div>
        <div className="flex-1 flex justify-center overflow-hidden">
          <Chat
            sessionId={activeSessionId}
            onSessionCreated={(id) => {
              setActiveSessionId(id);
              sidebarRef.current?.refresh();
            }}
          />
        </div>
      </div>
    </div>
  );
}

export default App;
