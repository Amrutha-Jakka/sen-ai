import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";
import Groq from "groq-sdk";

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

// Chat route: send a message (and recent history), get an AI reply back
app.post("/api/chat", async (req, res) => {
  const { message, imageUrl, history } = req.body;

  if (!message && !imageUrl) {
    return res.status(400).json({ error: "Message is required" });
  }

  const earlier = cleanHistory(history);

  try {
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
          ...earlier,
          { role: "user", content: message },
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
            content: `User asked: ${message || "(sent an image)"}\nAssistant replied: ${reply}`,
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
