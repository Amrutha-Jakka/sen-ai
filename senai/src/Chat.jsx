import { useState, useRef, useEffect } from "react";
import { supabase } from "./supabaseClient";

export default function Chat({ sessionId, onSessionCreated }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [editingIndex, setEditingIndex] = useState(null);
  const [editText, setEditText] = useState("");
  const [copiedIndex, setCopiedIndex] = useState(null);
  const [pendingFile, setPendingFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const logRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => {
    if (!sessionId) {
      setMessages([]);
      return;
    }

    const loadMessages = async () => {
      const { data, error } = await supabase
        .from("messages")
        .select("id, role, content, file_url, file_name")
        .eq("session_id", sessionId)
        .order("created_at", { ascending: true });

      if (!error && data) {
        setMessages(data);
        setSuggestions([]);
      }
    };

    loadMessages();
  }, [sessionId]);

  const getReply = async (text, imageUrl) => {
    const res = await fetch("https://sen-ai-backend.onrender.com/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, imageUrl: imageUrl || null }),
    });
    return res.json();
  };

  const ensureSession = async (firstMessageText) => {
    if (sessionId) return sessionId;

    const {
      data: { user },
    } = await supabase.auth.getUser();

    const title =
      firstMessageText.length > 40
        ? firstMessageText.slice(0, 40) + "…"
        : firstMessageText || "New chat";

    const { data: newSession, error } = await supabase
      .from("chat_sessions")
      .insert({ user_id: user.id, title })
      .select()
      .single();

    if (error) throw error;
    onSessionCreated(newSession.id);
    return newSession.id;
  };

  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    if (file) setPendingFile(file);
    e.target.value = "";
  };

  const uploadFile = async (file, userId) => {
    const path = `${userId}/${Date.now()}-${file.name}`;

    const { error } = await supabase.storage
      .from("chat-uploads")
      .upload(path, file);

    if (error) throw error;

    const {
      data: { publicUrl },
    } = supabase.storage.from("chat-uploads").getPublicUrl(path);

    return publicUrl;
  };

  const submitText = async (userText) => {
    if (!userText.trim() && !pendingFile) return;

    const fileToSend = pendingFile;
    setInput("");
    setPendingFile(null);
    setSuggestions([]);
    setLoading(true);

    let fileUrl = null;
    let fileName = null;

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (fileToSend) {
        setUploading(true);
        fileUrl = await uploadFile(fileToSend, user.id);
        fileName = fileToSend.name;
        setUploading(false);
      }

      setMessages((prev) => [
        ...prev,
        { role: "user", content: userText, file_url: fileUrl, file_name: fileName },
      ]);

      const currentSessionId = await ensureSession(userText || fileName);

      await supabase.from("messages").insert({
        session_id: currentSessionId,
        role: "user",
        content: userText,
        file_url: fileUrl,
        file_name: fileName,
      });

      const isImg = fileName ? /\.(png|jpe?g|jfif|gif|webp|bmp)$/i.test(fileName) : false;
      const promptText = fileUrl && !isImg
        ? `${userText}\n\n[User attached a file: ${fileName}]`
        : userText;
      const data = await getReply(promptText, fileUrl && isImg ? fileUrl : null);

      if (data.error) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.error, error: true },
        ]);
        setSuggestions([]);
      } else {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.reply },
        ]);
        setSuggestions(data.suggestions || []);
        await supabase.from("messages").insert({
          session_id: currentSessionId,
          role: "assistant",
          content: data.reply,
        });
      }
    } catch (err) {
      setUploading(false);
      setSuggestions([]);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: err.message, error: true },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const sendMessage = (e) => {
    e.preventDefault();
    submitText(input);
  };

  const sendSuggestion = (text) => {
    submitText(text);
  };

  const handleCopy = (text, index) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 1500);
  };

  const startEdit = (index, currentText) => {
    setEditingIndex(index);
    setEditText(currentText);
  };

  const cancelEdit = () => {
    setEditingIndex(null);
    setEditText("");
  };

  const persistMessages = async (finalMessages) => {
    if (!sessionId) return;
    await supabase.from("messages").delete().eq("session_id", sessionId);
    const rows = finalMessages.map((m) => ({
      session_id: sessionId,
      role: m.role,
      content: m.content,
      file_url: m.file_url || null,
      file_name: m.file_name || null,
    }));
    await supabase.from("messages").insert(rows);
  };

  const submitEdit = async (index) => {
    if (!editText.trim()) return;

    const newText = editText;
    const truncated = messages.slice(0, index);
    const updatedUserMsg = { role: "user", content: newText };
    setMessages([...truncated, updatedUserMsg]);
    setEditingIndex(null);
    setEditText("");
    setLoading(true);
    setSuggestions([]);

    try {
      const data = await getReply(newText);
      const finalMessages = data.error
        ? [...truncated, updatedUserMsg, { role: "assistant", content: data.error, error: true }]
        : [...truncated, updatedUserMsg, { role: "assistant", content: data.reply }];

      setMessages(finalMessages);
      if (!data.error) setSuggestions(data.suggestions || []);
      await persistMessages(finalMessages);
    } catch (err) {
      setMessages([...truncated, updatedUserMsg, { role: "assistant", content: err.message, error: true }]);
    } finally {
      setLoading(false);
    }
  };

  const regenerate = async (index) => {
    const priorUserMsg = [...messages.slice(0, index)].reverse().find((m) => m.role === "user");
    if (!priorUserMsg) return;

    const truncated = messages.slice(0, index);
    setMessages(truncated);
    setLoading(true);
    setSuggestions([]);

    try {
      const data = await getReply(priorUserMsg.content);
      const finalMessages = data.error
        ? [...truncated, { role: "assistant", content: data.error, error: true }]
        : [...truncated, { role: "assistant", content: data.reply }];

      setMessages(finalMessages);
      if (!data.error) setSuggestions(data.suggestions || []);
      await persistMessages(finalMessages);
    } catch (err) {
      setMessages([...truncated, { role: "assistant", content: err.message, error: true }]);
    } finally {
      setLoading(false);
    }
  };

  const isImage = (name) => /\.(png|jpe?g|jfif|gif|webp|bmp)$/i.test(name || "");

  return (
    <div className="w-full max-w-2xl mx-auto flex flex-col px-3 sm:px-5 h-full">
      <div ref={logRef} className="flex-1 overflow-y-auto py-5 sm:py-7 flex flex-col gap-3 sm:gap-3.5">
        {messages.length === 0 && (
          <div className="m-auto text-center animate-fade-in px-4">
            <span className="inline-flex items-center gap-2 text-text-dim text-sm sm:text-[0.95rem]">
              <span className="relative flex w-1.5 h-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-60" />
                <span className="relative inline-flex rounded-full w-1.5 h-1.5 bg-accent" />
              </span>
              Say something to start the conversation
            </span>
          </div>
        )}

        {messages.map((msg, i) => (
          <div
            key={i}
            className={`group flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
          >
            {editingIndex === i ? (
              <div className="w-full max-w-[90%] sm:max-w-[85%] flex flex-col gap-2">
                <textarea
                  className="bg-surface-2 border border-accent-dim rounded-2xl px-4 py-2.5 text-sm sm:text-[0.95rem] text-text focus:outline-none resize-none"
                  rows={2}
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  autoFocus
                />
                <div className="flex gap-2 self-end">
                  <button onClick={cancelEdit} className="text-xs text-text-dim hover:text-text px-3 py-1.5 rounded-md border border-border transition-colors">
                    Cancel
                  </button>
                  <button onClick={() => submitEdit(i)} className="text-xs bg-accent text-[#1a1410] font-semibold px-3 py-1.5 rounded-md hover:brightness-110 transition-all">
                    Save &amp; resend
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div
                  className={
                    msg.role === "user"
                      ? "max-w-[90%] sm:max-w-[78%] px-3.5 sm:px-4 py-2.5 rounded-2xl rounded-br-md text-sm sm:text-[0.95rem] leading-relaxed whitespace-pre-wrap bg-surface-2 border border-border animate-fade-up"
                      : `max-w-[90%] sm:max-w-[78%] px-3.5 sm:px-4 py-2.5 rounded-2xl rounded-bl-md text-sm sm:text-[0.95rem] leading-relaxed whitespace-pre-wrap bg-surface border animate-fade-up ${
                          msg.error
                            ? "border-danger border-l-2"
                            : "border-border border-l-2 border-l-accent shadow-[-6px_0_16px_-12px_rgba(235,164,85,0.4)]"
                        }`
                  }
                >
                  {msg.file_url && (
                    <a
                      href={msg.file_url}
                      target="_blank"
                      rel="noreferrer"
                      className="block mb-2"
                    >
                      {isImage(msg.file_name) ? (
                        <img
                          src={msg.file_url}
                          alt={msg.file_name}
                          className="max-h-40 sm:max-h-48 rounded-lg border border-border"
                        />
                      ) : (
                        <span className="flex items-center gap-2 text-xs bg-surface-2 border border-border rounded-lg px-3 py-2 hover:border-accent-dim transition-colors">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <path d="M14 2v6h6" />
                          </svg>
                          {msg.file_name}
                        </span>
                      )}
                    </a>
                  )}
                  {msg.content}
                </div>

                <div className="flex items-center gap-3 mt-1 h-5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button onClick={() => handleCopy(msg.content, i)} className="text-[11px] text-text-dim hover:text-accent transition-colors">
                    {copiedIndex === i ? "Copied" : "Copy"}
                  </button>
                  {msg.role === "user" && (
                    <button onClick={() => startEdit(i, msg.content)} className="text-[11px] text-text-dim hover:text-accent transition-colors">
                      Edit
                    </button>
                  )}
                  {msg.role === "assistant" && !msg.error && (
                    <button onClick={() => regenerate(i)} className="text-[11px] text-text-dim hover:text-accent transition-colors">
                      Regenerate
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        ))}

        {loading && (
          <div className="self-start flex items-center gap-2 bg-surface border border-border border-l-2 border-l-accent rounded-2xl rounded-bl-md px-4 py-3 animate-fade-up">
            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce [animation-delay:-0.3s]" />
            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce [animation-delay:-0.15s]" />
            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-bounce" />
            {uploading && <span className="text-xs text-text-dim ml-1">Uploading file…</span>}
          </div>
        )}

        {!loading && suggestions.length > 0 && (
          <div className="flex flex-wrap gap-2 animate-fade-up">
            {suggestions.map((s, i) => (
              <button
                key={i}
                onClick={() => sendSuggestion(s)}
                className="text-xs text-text-dim border border-border rounded-full px-3.5 py-2 hover:border-accent-dim hover:text-accent hover:scale-[1.02] active:scale-[0.98] transition-all"
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>

      {pendingFile && (
        <div className="flex items-center gap-2 bg-surface-2 border border-border rounded-lg px-3 py-2 mb-2 text-xs text-text-dim">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6" />
          </svg>
          <span className="flex-1 truncate">{pendingFile.name}</span>
          <button onClick={() => setPendingFile(null)} className="text-text-dim hover:text-danger">
            ✕
          </button>
        </div>
      )}

      <form className="flex gap-1.5 sm:gap-2.5 py-3 sm:py-4 border-t border-border" onSubmit={sendMessage}>
        <input type="file" ref={fileInputRef} className="hidden" onChange={handleFileSelect} />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="shrink-0 w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-full border border-border text-text-dim hover:border-accent-dim hover:text-text transition-colors"
          title="Attach a file"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
          </svg>
        </button>
        <input
          className="flex-1 min-w-0 bg-surface border border-border rounded-full px-3.5 sm:px-4.5 py-2.5 sm:py-3 text-text placeholder:text-text-dim text-sm sm:text-[0.95rem] focus:outline-none focus:border-accent-dim focus:ring-2 focus:ring-accent/20 transition-all"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message SEN..."
        />
        <button
          className="shrink-0 bg-accent text-[#1a1410] rounded-full px-3.5 sm:px-5.5 py-2.5 sm:py-3 font-semibold text-sm hover:brightness-110 hover:scale-[1.03] active:scale-[0.97] disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:scale-100 transition-all flex items-center gap-1.5"
          type="submit"
          disabled={loading}
        >
          <span className="hidden sm:inline">Send</span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>
    </div>
  );
}