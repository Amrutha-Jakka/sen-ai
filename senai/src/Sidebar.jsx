import { useEffect, useRef, useState, useImperativeHandle, forwardRef } from "react";
import { supabase } from "./supabaseClient";

const Sidebar = forwardRef(function Sidebar(
  { activeSessionId, onSelectSession, onNewChat, onSessionDeleted, isOpen, onClose },
  ref
) {
  const [sessions, setSessions] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [confirmingId, setConfirmingId] = useState(null);
  const [note, setNote] = useState("");
  const cancelRef = useRef(false);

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

  // Hide error notes after a few seconds
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 4000);
    return () => clearTimeout(t);
  }, [note]);

  const startRename = (s) => {
    cancelRef.current = false;
    setConfirmingId(null);
    setEditingId(s.id);
    setEditTitle(s.title || "");
  };

  const saveRename = async (s) => {
    if (cancelRef.current) {
      cancelRef.current = false;
      return;
    }
    const title = editTitle.trim().slice(0, 60);
    setEditingId(null);
    if (!title || title === s.title) return;

    const previous = sessions;
    setSessions((list) => list.map((x) => (x.id === s.id ? { ...x, title } : x)));

    const { error } = await supabase
      .from("chat_sessions")
      .update({ title })
      .eq("id", s.id);

    if (error) {
      setSessions(previous);
      setNote("Couldn't rename that chat. Please try again.");
    }
  };

  const confirmDelete = async (s) => {
    setConfirmingId(null);
    const previous = sessions;
    setSessions((list) => list.filter((x) => x.id !== s.id));

    // Remove the chat's messages first, then the chat itself
    const { error: messagesError } = await supabase
      .from("messages")
      .delete()
      .eq("session_id", s.id);

    const { error } = messagesError
      ? { error: messagesError }
      : await supabase.from("chat_sessions").delete().eq("id", s.id);

    if (error) {
      setSessions(previous);
      setNote("Couldn't delete that chat. Please try again.");
      return;
    }

    onSessionDeleted?.(s.id);
  };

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

          {sessions.map((s) => {
            const isActive = activeSessionId === s.id;

            // Rename mode: the title becomes a text box
            if (editingId === s.id) {
              return (
                <div key={s.id} className="px-1 py-1">
                  <input
                    autoFocus
                    value={editTitle}
                    maxLength={60}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onBlur={() => saveRename(s)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") {
                        cancelRef.current = true;
                        setEditingId(null);
                      }
                    }}
                    className="w-full bg-surface-2 border border-accent-dim rounded-lg px-3 py-2 text-sm text-text focus:outline-none focus:ring-2 focus:ring-accent/20"
                  />
                </div>
              );
            }

            // Delete confirmation: asks before removing anything
            if (confirmingId === s.id) {
              return (
                <div
                  key={s.id}
                  className="bg-surface-2 border border-danger/40 rounded-lg px-3 py-2.5 animate-fade-in"
                >
                  <p className="text-xs text-text mb-2 truncate">
                    Delete &ldquo;{s.title || "New chat"}&rdquo;?
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => confirmDelete(s)}
                      className="flex-1 text-xs bg-danger text-[#1a1410] font-semibold rounded-md py-1.5 hover:brightness-110 transition-all"
                    >
                      Delete
                    </button>
                    <button
                      onClick={() => setConfirmingId(null)}
                      className="flex-1 text-xs text-text-dim border border-border rounded-md py-1.5 hover:text-text transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={s.id}
                className={`group flex items-center rounded-lg transition-colors ${
                  isActive
                    ? "bg-surface-2 border-l-2 border-l-accent"
                    : "hover:bg-surface-2"
                }`}
              >
                <button
                  onClick={() => {
                    onSelectSession(s.id);
                    onClose();
                  }}
                  className={`flex-1 min-w-0 text-left px-3 py-2.5 text-sm truncate ${
                    isActive ? "text-text" : "text-text-dim group-hover:text-text"
                  }`}
                >
                  {s.title || "New chat"}
                </button>

                <div className="flex items-center shrink-0 pr-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                  <button
                    onClick={() => startRename(s)}
                    aria-label="Rename chat"
                    title="Rename"
                    className="p-1.5 rounded-md text-text-dim hover:text-accent transition-colors"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                    </svg>
                  </button>
                  <button
                    onClick={() => {
                      setEditingId(null);
                      setConfirmingId(s.id);
                    }}
                    aria-label="Delete chat"
                    title="Delete"
                    className="p-1.5 rounded-md text-text-dim hover:text-danger transition-colors"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
                    </svg>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {note && (
          <p className="px-4 py-2.5 border-t border-border text-xs text-danger animate-fade-in">
            {note}
          </p>
        )}
      </aside>
    </>
  );
});

export default Sidebar;
