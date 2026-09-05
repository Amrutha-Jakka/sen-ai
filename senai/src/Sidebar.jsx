import { useEffect, useState, useImperativeHandle, forwardRef } from "react";
import { supabase } from "./supabaseClient";

const Sidebar = forwardRef(function Sidebar(
  { activeSessionId, onSelectSession, onNewChat, isOpen, onClose },
  ref
) {
  const [sessions, setSessions] = useState([]);

  const loadSessions = async () => {
    const { data, error } = await supabase
      .from("chat_sessions")
      .select("id, title, created_at")
      .order("created_at", { ascending: false });

    if (!error && data) {
      setSessions(data);
    }
  };

  useEffect(() => {
    loadSessions();
  }, []);

  useImperativeHandle(ref, () => ({
    refresh: loadSessions,
  }));

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-20 md:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed md:static z-30 top-0 left-0 h-full w-64 bg-surface border-r border-border flex flex-col transition-transform duration-200 ${
          isOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
        }`}
      >
        <div className="p-4 border-b border-border">
          <button
            onClick={() => {
              onNewChat();
              onClose();
            }}
            className="w-full flex items-center justify-center gap-2 bg-accent text-[#1a1410] rounded-lg py-2.5 font-semibold text-sm hover:brightness-110 hover:scale-[1.02] active:scale-[0.98] transition-all"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            New chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1">
          {sessions.length === 0 && (
            <p className="text-text-dim text-sm text-center mt-6 px-3">
              No conversations yet.
            </p>
          )}
          {sessions.map((s) => (
            <button
              key={s.id}
              onClick={() => {
                onSelectSession(s.id);
                onClose();
              }}
              className={`text-left px-3 py-2.5 rounded-lg text-sm truncate transition-colors ${
                activeSessionId === s.id
                  ? "bg-surface-2 border-l-2 border-l-accent text-text"
                  : "text-text-dim hover:bg-surface-2 hover:text-text"
              }`}
            >
              {s.title || "New chat"}
            </button>
          ))}
        </div>
      </aside>
    </>
  );
});

export default Sidebar;