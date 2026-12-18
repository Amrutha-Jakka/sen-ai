import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import Groq from "groq-sdk";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// Model names change over time. If you see "model_not_found" in the logs,
// check https://console.groq.com/docs/models and update these two lines.
const TEXT_MODEL = "openai/gpt-oss-20b";
const VISION_MODEL = "qwen/qwen3.8-27b";

const SYSTEM_PROMPT =
  "You are SEN, a helpful AI assistant. If asked your name or what you are, always say you are SEN. Never mention ChatGPT, OpenAI, Groq, or any underlying model or company.";

// How much of the earlier conversation is sent to the AI with each question
const MAX_HISTORY = 10;
const MAX_CONTENT_CHARS = 4000;

function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim()
    )
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CONTENT_CHARS) }));
}

// ---------- Reading uploaded documents (PDF, Word, text files) ----------

const MAX_DOC_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_DOC_CHARS = 15000; // how much document text is sent to the AI
const TEXT_EXTENSIONS = [
  "txt", "md", "csv", "json", "js", "jsx", "ts", "tsx", "py", "java", "c", "cpp",
  "h", "html", "css", "xml", "yml", "yaml", "sql", "log", "ini",
];

// Remember recently read documents so follow-up questions are fast
const docCache = new Map();

function extensionOf(name) {
  const match = /\.([a-z0-9]+)$/i.exec(name || "");
  return match ? match[1].toLowerCase() : "";
}

// Only files from our own Supabase storage bucket may be downloaded
function isOwnStorageUrl(url) {
  try {
    const target = new URL(url);
    const base = new URL(process.env.SUPABASE_URL);
    return (
      target.protocol === base.protocol &&
      target.hostname === base.hostname &&
      target.pathname.startsWith("/storage/v1/object/public/chat-uploads/")
    );
  } catch {
    return false;
  }
}

async function extractText(buffer, name) {
  const ext = extensionOf(name);

  if (ext === "pdf") {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText({ pageJoiner: "\n\n" });
      return result.text || "";
    } finally {
      await parser.destroy();
    }
  }

  if (ext === "docx") {
    const result = await mammoth.extractRawText({ buffer });
    return result.value || "";
  }

  if (TEXT_EXTENSIONS.includes(ext)) {
    return buffer.toString("utf8");
  }

  throw new Error("unsupported");
}

// Returns { text, note }. It never throws: problems come back as a note.
async function readDocument(url, name) {
  if (docCache.has(url)) return docCache.get(url);

  let result;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error("download");

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_DOC_BYTES) {
      return { text: "", note: "the file is larger than 10 MB" };
    }

    const raw = (await extractText(buffer, name))
      .replace(/\r/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    if (!raw) {
      return {
        text: "",
        note: "it has no selectable text (it may be a scanned document or a picture of text)",
      };
    }

    result =
      raw.length > MAX_DOC_CHARS
        ? {
            text: raw.slice(0, MAX_DOC_CHARS),
            note: "only the first part of the document was read because it is long",
          }
        : { text: raw, note: "" };
  } catch (err) {
    return {
      text: "",
      note:
        err.message === "unsupported"
          ? "this file type cannot be read yet (supported: PDF, Word .docx and text files)"
          : "the file could not be opened",
    };
  }

  docCache.set(url, result);
  if (docCache.size > 30) docCache.delete(docCache.keys().next().value);
  return result;
}

// Instructions that give the AI the document text
function buildDocumentContext(name, doc) {
  const safeName = (name || "document").replace(/["\r\n]/g, "").slice(0, 100);
  if (doc.text) {
    return `The user attached a document named "${safeName}". Use its text to answer the user's questions about it.${
      doc.note ? ` Note: ${doc.note}.` : ""
    }\n\nDocument text:\n"""\n${doc.text}\n"""`;
  }
  return `The user attached a file named "${safeName}", but ${doc.note}. Tell the user this briefly and suggest what they can do, for example upload a text-based PDF or paste the text into the chat.`;
}

// Basic health check route
app.get("/", (req, res) => {
  res.json({ message: "SEN backend is running" });
});

// Check the Supabase connection
app.get("/api/health/supabase", async (req, res) => {
  const { error } = await supabase.auth.getSession();
  if (error) {
    return res.status(500).json({ connected: false, error: error.message });
  }
  res.json({ connected: true });
});

// Chat route: send a message (plus recent history and any attachment), get an AI reply
app.post("/api/chat", async (req, res) => {
  const { message, imageUrl, history, documentUrl, documentName } = req.body;

  if (!message && !imageUrl && !documentUrl) {
    return res.status(400).json({ error: "Message is required" });
  }

  const earlier = cleanHistory(history);

  try {
    // If a document is attached, read its text and give it to the AI
    let documentMessages = [];
    if (documentUrl) {
      if (!isOwnStorageUrl(documentUrl)) {
        return res.status(400).json({ error: "Invalid file link" });
      }
      const doc = await readDocument(documentUrl, documentName);
      documentMessages = [
        { role: "system", content: buildDocumentContext(documentName, doc) },
      ];
    }

    const question =
      message || (documentUrl ? "Please summarize this document." : "");

    let completion;

    if (imageUrl) {
      // Use a vision-capable model when an image is attached
      completion = await groq.chat.completions.create({
        model: VISION_MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          ...earlier,
          {
            role: "user",
            content: [
              { type: "text", text: message || "Describe this image." },
              { type: "image_url", image_url: { url: imageUrl } },
            ],
          },
        ],
      });
    } else {
      completion = await groq.chat.completions.create({
        model: TEXT_MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          ...documentMessages,
          ...earlier,
          { role: "user", content: question },
        ],
      });
    }

    const reply = completion.choices[0].message.content;

    // Generate short follow-up question suggestions based on the reply
    let suggestions = [];
    try {
      const suggestionCompletion = await groq.chat.completions.create({
        model: TEXT_MODEL,
        messages: [
          {
            role: "system",
            content:
              "Based on the assistant's last reply, suggest exactly 3 short, natural follow-up questions the user might ask next. Respond ONLY with a JSON array of 3 strings, nothing else. No markdown, no explanation.",
          },
          {
            role: "user",
            content: `User asked: ${question || "(sent an image)"}\nAssistant replied: ${reply}`,
          },
        ],
      });
      const raw = suggestionCompletion.choices[0].message.content.trim();
      const cleaned = raw.replace(/```json|```/g, "").trim();
      suggestions = JSON.parse(cleaned);
      if (!Array.isArray(suggestions)) suggestions = [];
    } catch (suggestErr) {
      suggestions = [];
    }

    res.json({ reply, suggestions });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to get AI response" });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`SEN backend listening on http://localhost:${PORT}`);
});
