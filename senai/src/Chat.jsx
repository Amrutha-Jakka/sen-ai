import { useState, useRef, useEffect } from "react";
import { supabase } from "./supabaseClient";

// Browser speech features (Chrome, Edge and Safari support them; Firefox has no speech input)
const SpeechRecognition =
  typeof window !== "undefined"
    ? window.SpeechRecognition || window.webkitSpeechRecognition
    : null;
const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

// Clean markdown symbols and split text into short chunks so long replies read smoothly
const toSpeechChunks = (text) => {
  const clean = text
    .replace(/\[(.*?)\]\(.*?\)/g, "$1")
    .replace(/[*_`#>~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]*\s*/g) || [clean];
  const chunks = [];
  let current = "";
  for (const s of sentences) {
    if ((current + s).length > 180 && current) {
      chunks.push(current.trim());
      current = s;
    } else {
      current += s;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
};

// The last few messages of the chat, sent to the AI so it can answer in context
const buildHistory = (list) =>
  list
    .filter((m) => !m.error && m.content && m.content.trim())
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content }));

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_IMAGE_SIDE = 2048; // larger photos are shrunk so the AI can read them
const RESIZABLE_RE = /\.(png|jpe?g|jfif|webp|bmp)$/i;

// Shrinks very large photos before upload. Small images and other files are left as they are.
const prepareFile = async (file) => {
  if (!RESIZABLE_RE.test(file.name) || typeof createImageBitmap !== "function") return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() =>
      createImageBitmap(file)
    );
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= MAX_IMAGE_SIDE) {
      bitmap.close();
      return file;
    }
    const scale = MAX_IMAGE_SIDE / longest;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
};
const IMAGE_RE = /\.(png|jpe?g|jfif|gif|webp|bmp)$/i;

// The newest attachment in a chat, so follow-up questions can still use it
const attachmentFor = (list) => {
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m.file_url) {
      return IMAGE_RE.test(m.file_name || "")
        ? { imageUrl: m.file_url }
        : { documentUrl: m.file_url, documentName: m.file_name };
    }
  }
  return {};
};

// ---------- Calendar and email helpers ----------

const pad2 = (n) => String(n).padStart(2, "0");

// Current local time, so SEN can work out "tomorrow at 5pm"
const localNowString = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

// "2026-12-19T17:00" -> "20261219T170000", "2026-12-19" -> "20261219"
const toCalStamp = (s) => s.replace(/[-:]/g, "") + (s.includes("T") ? "00" : "");

const partsOf = (start) => {
  const [d, t = "00:00"] = start.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  return { y, mo, da, h, mi };
};

const addMinutes = (start, minutes) => {
  const { y, mo, da, h, mi } = partsOf(start);
  const dt = new Date(Date.UTC(y, mo - 1, da, h, mi + minutes));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}T${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}`;
};

const addDays = (date, days) => {
  const { y, mo, da } = partsOf(date);
  const dt = new Date(Date.UTC(y, mo - 1, da + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
};

const eventEnd = (ev) =>
  ev.start.includes("T") ? addMinutes(ev.start, ev.durationMinutes) : addDays(ev.start, 1);

const googleCalendarUrl = (ev, timeZone) => {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: ev.title,
    dates: `${toCalStamp(ev.start)}/${toCalStamp(eventEnd(ev))}`,
    details: ev.description || "",
    location: ev.location || "",
  });
  if (timeZone && ev.start.includes("T")) params.set("ctz", timeZone);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
};

const icsEscape = (t) =>
  (t || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");

// A .ics file works with Google Calendar, Outlook and Apple Calendar
const buildIcs = (ev) => {
  const timed = ev.start.includes("T");
  const when = (s) => (timed ? `:${toCalStamp(s)}` : `;VALUE=DATE:${toCalStamp(s)}`);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SEN//Assistant//EN",
    "BEGIN:VEVENT",
    `UID:${Date.now()}@sen-assistant`,
    `DTSTAMP:${stamp}`,
    `DTSTART${when(ev.start)}`,
    `DTEND${when(eventEnd(ev))}`,
    `SUMMARY:${icsEscape(ev.title)}`,
    ev.location ? `LOCATION:${icsEscape(ev.location)}` : null,
    ev.description ? `DESCRIPTION:${icsEscape(ev.description)}` : null,
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
};

// Links are limited in length, so very long emails are cut here (Copy always has the full text)
const MAX_LINK_BODY = 1500;

const gmailUrl = (m) => {
  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: m.to || "",
    su: m.subject || "",
    body: (m.body || "").slice(0, MAX_LINK_BODY),
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
};

const mailtoUrl = (m) =>
  `mailto:${m.to || ""}?subject=${encodeURIComponent(m.subject || "")}&body=${encodeURIComponent(
    (m.body || "").slice(0, MAX_LINK_BODY)
  )}`;

const formatEventTime = (ev) => {
  const { y, mo, da, h, mi } = partsOf(ev.start);
  const day = new Date(y, mo - 1, da, h, mi).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  if (!ev.start.includes("T")) return `${day} · All day`;
  const time = (s) => {
    const p = partsOf(s);
    return new Date(p.y, p.mo - 1, p.da, p.h, p.mi).toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  };
  return `${day} · ${time(ev.start)} – ${time(eventEnd(ev))}`;
};

// Buttons shown under a reply when the user asked for a calendar event or an email
function ActionCard({ action }) {
  const [copied, setCopied] = useState(false);

  const button =
    "text-xs border border-border rounded-full px-3 py-1.5 text-text-dim hover:border-accent-dim hover:text-accent transition-colors";
  const primary =
    "text-xs bg-accent text-[#1a1410] font-semibold rounded-full px-3 py-1.5 hover:brightness-110 transition-all";

  if (action.type === "event") {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const downloadIcs = () => {
      const blob = new Blob([buildIcs(action)], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${action.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "event"}.ics`;
      link.click();
      URL.revokeObjectURL(url);
    };

    return (
      <div className="w-full max-w-[90%] sm:max-w-[78%] mt-2 bg-surface-2 border border-border rounded-xl p-3 text-sm animate-fade-up">
        <p className="text-[11px] uppercase tracking-wide text-accent mb-1">Calendar event</p>
        <p className="font-semibold text-text">{action.title}</p>
        <p className="text-text-dim text-xs mt-0.5">{formatEventTime(action)}</p>
        {action.location && <p className="text-text-dim text-xs mt-0.5">{action.location}</p>}
        <div className="flex flex-wrap gap-2 mt-3">
          <a
            href={googleCalendarUrl(action, timeZone)}
            target="_blank"
            rel="noreferrer"
            className={primary}
          >
            Add to Google Calendar
          </a>
          <button onClick={downloadIcs} className={button}>
            Download .ics
          </button>
        </div>
      </div>
    );
  }

  if (action.type === "email") {
    const copyEmail = () => {
      const full = `${action.to ? `To: ${action.to}\n` : ""}Subject: ${action.subject}\n\n${action.body}`;
      navigator.clipboard.writeText(full);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    };

    return (
      <div className="w-full max-w-[90%] sm:max-w-[78%] mt-2 bg-surface-2 border border-border rounded-xl p-3 text-sm animate-fade-up">
        <p className="text-[11px] uppercase tracking-wide text-accent mb-1">Email draft</p>
        {action.to && <p className="text-text-dim text-xs">To: {action.to}</p>}
        <p className="font-semibold text-text">{action.subject || "(no subject)"}</p>
        <p className="text-text-dim text-xs mt-1 whitespace-pre-wrap line-clamp-4">{action.body}</p>
        <div className="flex flex-wrap gap-2 mt-3">
          <a href={gmailUrl(action)} target="_blank" rel="noreferrer" className={primary}>
            Open in Gmail
          </a>
          <a href={mailtoUrl(action)} className={button}>
            Open in email app
          </a>
          <button onClick={copyEmail} className={button}>
            {copied ? "Copied" : "Copy email"}
          </button>
        </div>
        <p className="text-[11px] text-text-dim mt-2">
          Nothing is sent until you press Send in your email.
        </p>
      </div>
    );
  }

  return null;
}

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
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState(null);
  const [voiceNote, setVoiceNote] = useState("");
  const logRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const voiceReplyRef = useRef(false);
  const submitRef = useRef(null);

  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => {
    if (!sessionId) {
      setMessages([]);
      stopSpeaking();
      return;
    }

    stopSpeaking();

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

  // Keep a reference to the latest submit function for the voice callbacks
  useEffect(() => {
    submitRef.current = submitText;
  });

  // Hide voice notes after a few seconds
  useEffect(() => {
    if (!voiceNote) return;
    const t = setTimeout(() => setVoiceNote(""), 5000);
    return () => clearTimeout(t);
  }, [voiceNote]);

  // Stop listening and speaking when the chat screen closes
  useEffect(() => {
    return () => {
      if (canSpeak) window.speechSynthesis.cancel();
      recognitionRef.current?.abort();
    };
  }, []);

  const stopSpeaking = () => {
    if (canSpeak) window.speechSynthesis.cancel();
    setSpeaking(false);
    setSpeakingIndex(null);
  };

  const speak = (text, index = null) => {
    if (!canSpeak || !text) return;
    window.speechSynthesis.cancel();
    const chunks = toSpeechChunks(text);
    if (chunks.length === 0) return;

    const voices = window.speechSynthesis.getVoices();
    const voice =
      voices.find((v) => v.lang === "en-IN") ||
      voices.find((v) => v.lang.startsWith("en"));

    setSpeaking(true);
    setSpeakingIndex(index);

    chunks.forEach((chunk, i) => {
      const utterance = new SpeechSynthesisUtterance(chunk);
      utterance.lang = "en-IN";
      if (voice) utterance.voice = voice;
      utterance.rate = 1;
      if (i === chunks.length - 1) {
        utterance.onend = () => {
          setSpeaking(false);
          setSpeakingIndex(null);
        };
      }
      utterance.onerror = (e) => {
        if (e.error === "interrupted" || e.error === "canceled") return;
        setSpeaking(false);
        setSpeakingIndex(null);
      };
      window.speechSynthesis.speak(utterance);
    });
  };

  const toggleListening = () => {
    if (!SpeechRecognition) return;
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }

    stopSpeaking();
    setVoiceNote("");

    const rec = new SpeechRecognition();
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.continuous = false;

    let finalText = "";

    rec.onstart = () => setListening(true);

    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const transcript = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += transcript;
        else interim += transcript;
      }
      setInput((finalText + interim).trim());
    };

    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setVoiceNote("Microphone access is blocked. Allow it in your browser's site settings.");
      } else if (e.error === "audio-capture") {
        setVoiceNote("No microphone found on this device. Connect one, or type your message instead.");
      } else if (e.error === "no-speech") {
        setVoiceNote("I didn't hear anything. Tap the mic and try again.");
      } else if (e.error !== "aborted") {
        setVoiceNote("Voice input stopped. Please try again.");
      }
    };

    rec.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      const text = finalText.trim();
      if (text) {
        voiceReplyRef.current = true;
        submitRef.current?.(text);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const getReply = async (text, attachment = {}, history = []) => {
    const res = await fetch("https://sen-ai-backend.onrender.com/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        imageUrl: attachment.imageUrl || null,
        documentUrl: attachment.documentUrl || null,
        documentName: attachment.documentName || null,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        localNow: localNowString(),
        history,
      }),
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
    if (file && file.size > MAX_FILE_BYTES) {
      setVoiceNote("That file is larger than 10 MB. Please choose a smaller one.");
    } else if (file) {
      setPendingFile(file);
    }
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

    // If this message was spoken, SEN speaks the reply back
    const speakReply = voiceReplyRef.current;
    voiceReplyRef.current = false;

    stopSpeaking();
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
        const prepared = await prepareFile(fileToSend);
        fileUrl = await uploadFile(prepared, user.id);
        fileName = prepared.name;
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

      // A new file is used for this question; otherwise keep using the chat's latest file
      const attachment = fileUrl
        ? IMAGE_RE.test(fileName)
          ? { imageUrl: fileUrl }
          : { documentUrl: fileUrl, documentName: fileName }
        : attachmentFor(messages);
      const data = await getReply(userText, attachment, buildHistory(messages));

      if (data.error) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.error, error: true },
        ]);
        setSuggestions([]);
      } else {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.reply, action: data.action || null },
        ]);
        setSuggestions(data.suggestions || []);
        if (speakReply) speak(data.reply);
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
    stopSpeaking();

    try {
      const data = await getReply(newText, attachmentFor(truncated), buildHistory(truncated));
      const finalMessages = data.error
        ? [...truncated, updatedUserMsg, { role: "assistant", content: data.error, error: true }]
        : [...truncated, updatedUserMsg, { role: "assistant", content: data.reply, action: data.action || null }];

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
    stopSpeaking();

    try {
      const priorIndex = truncated.lastIndexOf(priorUserMsg);
      const data = await getReply(
        priorUserMsg.content,
        attachmentFor(truncated),
        buildHistory(truncated.slice(0, priorIndex))
      );
      const finalMessages = data.error
        ? [...truncated, { role: "assistant", content: data.error, error: true }]
        : [...truncated, { role: "assistant", content: data.reply, action: data.action || null }];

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
              {SpeechRecognition
                ? "Type a message, or tap the mic and speak"
                : "Say something to start the conversation"}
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

                <div className="flex items-center gap-3 mt-1 h-5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button onClick={() => handleCopy(msg.content, i)} className="text-[11px] text-text-dim hover:text-accent transition-colors">
                    {copiedIndex === i ? "Copied" : "Copy"}
                  </button>
                  {canSpeak && msg.role === "assistant" && !msg.error && (
                    <button
                      onClick={() => (speaking && speakingIndex === i ? stopSpeaking() : speak(msg.content, i))}
                      className="text-[11px] text-text-dim hover:text-accent transition-colors"
                    >
                      {speaking && speakingIndex === i ? "Stop" : "Listen"}
                    </button>
                  )}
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

                {msg.action && <ActionCard action={msg.action} />}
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

      {listening && (
        <div className="flex items-center gap-2 mb-2 text-xs text-accent animate-fade-in">
          <span className="relative flex w-2 h-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75" />
            <span className="relative inline-flex rounded-full w-2 h-2 bg-accent" />
          </span>
          Listening… speak now, then pause to send
        </div>
      )}

      {speaking && (
        <div className="flex items-center justify-between gap-2 bg-surface border border-border border-l-2 border-l-accent rounded-lg px-3 py-2 mb-2 text-xs text-text-dim animate-fade-in">
          <span className="flex items-center gap-2">
            <span className="flex items-end gap-0.5 h-3">
              <span className="w-0.5 h-1.5 bg-accent animate-pulse" />
              <span className="w-0.5 h-3 bg-accent animate-pulse [animation-delay:-0.2s]" />
              <span className="w-0.5 h-2 bg-accent animate-pulse [animation-delay:-0.4s]" />
            </span>
            SEN is speaking…
          </span>
          <button onClick={stopSpeaking} className="text-accent hover:brightness-110 font-semibold">
            Stop
          </button>
        </div>
      )}

      {voiceNote && !listening && (
        <p className="mb-2 text-xs text-danger animate-fade-in">{voiceNote}</p>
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
        {SpeechRecognition && (
          <button
            type="button"
            onClick={toggleListening}
            disabled={loading}
            className={`relative shrink-0 w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-full border transition-colors disabled:opacity-60 ${
              listening
                ? "bg-accent text-[#1a1410] border-accent"
                : "border-border text-text-dim hover:border-accent-dim hover:text-text"
            }`}
            title={listening ? "Stop listening" : "Speak your message"}
          >
            {listening && <span className="absolute inset-0 rounded-full bg-accent/40 animate-ping" />}
            <svg className="relative" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" />
            </svg>
          </button>
        )}
        <input
          className="flex-1 min-w-0 bg-surface border border-border rounded-full px-3.5 sm:px-4.5 py-2.5 sm:py-3 text-text placeholder:text-text-dim text-sm sm:text-[0.95rem] focus:outline-none focus:border-accent-dim focus:ring-2 focus:ring-accent/20 transition-all"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={listening ? "Listening…" : "Message SEN..."}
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
