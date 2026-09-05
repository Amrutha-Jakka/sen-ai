import { useState } from "react";
import { supabase } from "./supabaseClient";

export default function Login() {
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage("");
    setIsError(false);

    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        setMessage("Check your email to confirm your account.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      setIsError(true);
      setMessage(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-bg relative overflow-hidden">
      <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-accent/10 blur-3xl pointer-events-none animate-float" />
      <div className="absolute -bottom-24 -right-16 w-80 h-80 rounded-full bg-accent/[0.06] blur-3xl pointer-events-none animate-float-slow" />

      <div className="relative w-full max-w-sm bg-surface border border-border rounded-2xl p-9 animate-fade-up">
        <div className="mb-7">
          <span className="inline-flex items-center gap-2.5 font-display font-semibold text-2xl">
            <span className="relative flex w-2 h-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-75" />
              <span className="relative inline-flex rounded-full w-2 h-2 bg-accent" />
            </span>
            SEN
          </span>
          <h1 className="font-display text-2xl font-medium mt-4 mb-1">
            {mode === "signup" ? "Create an account" : "Welcome back"}
          </h1>
          <p className="text-text-dim text-sm">
            {mode === "signup"
              ? "Set up access to start a conversation."
              : "Sign in to pick up where you left off."}
          </p>
        </div>

        <form className="flex flex-col gap-3.5" onSubmit={handleSubmit}>
          <input
            className="bg-surface-2 border border-border rounded-lg px-3.5 py-3 text-text placeholder:text-text-dim text-[0.95rem] focus:outline-none focus:border-accent-dim focus:ring-2 focus:ring-accent/20 transition-all"
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <input
            className="bg-surface-2 border border-border rounded-lg px-3.5 py-3 text-text placeholder:text-text-dim text-[0.95rem] focus:outline-none focus:border-accent-dim focus:ring-2 focus:ring-accent/20 transition-all"
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={6}
          />
          <button
            className="mt-1.5 bg-accent text-[#1a1410] rounded-lg py-3 font-semibold text-[0.95rem] hover:brightness-110 hover:scale-[1.015] active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:scale-100 transition-all"
            type="submit"
            disabled={loading}
          >
            {loading ? "Please wait..." : mode === "signup" ? "Sign up" : "Sign in"}
          </button>
        </form>

        {message && (
          <p className={`mt-4 text-sm leading-relaxed animate-fade-in ${isError ? "text-danger" : "text-text-dim"}`}>
            {message}
          </p>
        )}

        <p className="mt-5 text-sm text-text-dim">
          {mode === "signup" ? "Already have an account?" : "Don't have an account?"}{" "}
          <button
            className="text-accent underline underline-offset-2 hover:text-accent-dim transition-colors"
            onClick={() => {
              setMode(mode === "signup" ? "signin" : "signup");
              setMessage("");
              setIsError(false);
            }}
          >
            {mode === "signup" ? "Sign in" : "Sign up"}
          </button>
        </p>
      </div>
    </div>
  );
}