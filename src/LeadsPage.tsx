import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Phone,
  Copy,
  MessageCircle,
  LogOut,
  Bot,
  X,
  Send,
  Mic,
  Volume2,
  VolumeX,
  Languages,
} from "lucide-react";

const LOGIN_VALIDATE_API =
  "https://thetoxicbranding.app.n8n.cloud/webhook/33154c83-7661-4190-98b3-127843ab5048";
const REGISTER_API = "https://thetoxicbranding.app.n8n.cloud/webhook/register";
const MY_LEADS_API =
  "https://thetoxicbranding.app.n8n.cloud/webhook/7b4461e4-b5f4-47d9-93ff-024bf8ac7feb";

const MENTOR_CHAT_API =
  import.meta.env.VITE_MENTOR_CHAT_API ||
  "https://thetoxicbranding.app.n8n.cloud/webhook/0980cdbe-c588-4e73-ae49-76814554a564";

const WHATSAPP_CUSTOM_COST = 100;

interface Lead {
  lead_id: string;
  name: string;
  phone: string;
  category: string;
  city: string;
  requirement: string;
  need: string;
  whatsapp_message?: string;
}

interface Session {
  token: string;
  name: string;
  points: number | null;
  leads: Lead[];
}

interface Toast {
  id: number;
  type: "success" | "error" | "info";
  message: string;
}

interface ChatMessage {
  id: number;
  sender: "user" | "bot";
  text: string;
}

const postJsonStrict = async (url: string, data: Record<string, any>) => {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });

    const contentType = response.headers.get("content-type");
    const rawText = await response.text();

    if (!contentType || !contentType.includes("application/json")) {
      return {
        ok: false,
        status: response.status,
        json: null,
        rawText,
        error: `API not returning JSON: ${rawText.substring(0, 200)}`,
      };
    }

    const json = JSON.parse(rawText);
    return { ok: response.ok && json.ok === true, status: response.status, json, rawText };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      json: null,
      rawText: "",
      error: error instanceof Error ? error.message : "Network error",
    };
  }
};

const getOrCreateSessionId = () => {
  try {
    const key = "lgt_session_id";
    const existing = localStorage.getItem(key);
    if (existing && existing.trim()) return existing.trim();
    const rnd = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    localStorage.setItem(key, rnd);
    return rnd;
  } catch {
    return `sess_${Date.now()}`;
  }
};

const isSpeechRecognitionSupported = () =>
  typeof window !== "undefined" &&
  (!!(window as any).SpeechRecognition || !!(window as any).webkitSpeechRecognition);

const getSpeechRecognitionCtor = () =>
  (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

/**
 * ✅ Blogger-style phone sanitize (same idea)
 * - Keep digits only
 * - If 10 digits => assume India and prefix 91
 * - If 11 digits and starts with 0 => convert 0XXXXXXXXXX -> 91XXXXXXXXXX
 */
const sanitizePhoneForWhatsApp = (phone: string) => {
  let digits = String(phone || "").replace(/\D/g, "").trim();
  if (digits.length === 11 && digits.startsWith("0")) digits = "91" + digits.slice(1);
  if (digits.length === 10) digits = "91" + digits;
  return digits;
};

/**
 * ✅ Blogger-style WhatsApp URL (works great)
 * We keep wa.me as you already proved it works in Blogger.
 */
const buildWaMeUrl = (phone: string, message: string) => {
  const digits = sanitizePhoneForWhatsApp(phone);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
};

const LeadsPage: React.FC = () => {
  const [session, setSession] = useState<Session>({
    token: "",
    name: "",
    points: null,
    leads: [],
  });

  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [isRegisterMode, setIsRegisterMode] = useState(false);
  const [statusMessage, setStatusMessage] = useState("Login to view your leads.");
  const [isLoading, setIsLoading] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [isLoadingLeads, setIsLoadingLeads] = useState(false);

  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 1,
      sender: "bot",
      text: "Hi! I’m TARA — your mentor. Login first, then ask me anything about your progress.",
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [chatLanguage, setChatLanguage] = useState<"en-IN" | "hi-IN" | "te-IN">("en-IN");
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [sttError, setSttError] = useState<string | null>(null);

  const whatsappLockRef = useRef<Set<string>>(new Set());
  const chatEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);
  const latestInputRef = useRef<string>("");

  const addToast = (type: Toast["type"], message: string) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  };

  const handleLogin = async () => {
    if (!userId.trim() || !password.trim()) {
      setStatusMessage("Enter user id and password.");
      return;
    }

    setIsLoading(true);
    setStatusMessage("Validating...");

    const result = await postJsonStrict(LOGIN_VALIDATE_API, {
      login_user_id: userId,
      login_password: password,
    });

    setIsLoading(false);

    if (!result.ok) {
      const errorMsg = result.error || result.json?.error || result.json?.message || "Invalid login";
      setStatusMessage(errorMsg);
      addToast("error", errorMsg);
      return;
    }

    const token = result.json?.token;
    const name = result.json?.name || "User";
    const points = result.json?.new_points ?? result.json?.points ?? 0;

    if (!token) {
      setStatusMessage("Login OK but token missing in response.");
      addToast("error", "Token missing in response");
      return;
    }

    setSession({ token, name, points, leads: [] });
    setStatusMessage("Login successful. Loading leads...");
    addToast("success", `Welcome, ${name}`);

    await loadMyLeads(token);
  };

  const handleRegister = async () => {
    if (!userId.trim() || !password.trim() || !fullName.trim()) {
      setStatusMessage("Please fill in all fields.");
      return;
    }

    if (password !== confirmPassword) {
      setStatusMessage("Passwords do not match.");
      addToast("error", "Passwords do not match");
      return;
    }

    if (password.length < 6) {
      setStatusMessage("Password must be at least 6 characters.");
      addToast("error", "Password too short");
      return;
    }

    setIsLoading(true);
    setStatusMessage("Creating account...");

    const result = await postJsonStrict(REGISTER_API, {
      user_id: userId,
      password: password,
      full_name: fullName,
    });

    setIsLoading(false);

    if (!result.ok) {
      const errorMsg =
        result.error || result.json?.error || result.json?.message || "Registration failed";
      setStatusMessage(errorMsg);
      addToast("error", errorMsg);
      return;
    }

    addToast("success", "Account created successfully! Please login.");
    setStatusMessage("Account created! You can now login.");
    setIsRegisterMode(false);
    setPassword("");
    setConfirmPassword("");
    setFullName("");
  };

  const loadMyLeads = async (token?: string) => {
    const sessionToken = token || session.token;
    if (!sessionToken) return;

    setIsLoadingLeads(true);
    setStatusMessage("Loading leads...");

    const result = await postJsonStrict(MY_LEADS_API, { token: sessionToken });

    setIsLoadingLeads(false);

    if (!result.ok) {
      const errorMsg = result.error || result.json?.error || result.json?.message || "Failed to load leads";
      setStatusMessage(errorMsg);
      if (result.rawText && !result.json) {
        addToast("error", `API error: ${result.rawText.substring(0, 100)}`);
      } else {
        addToast("error", errorMsg);
      }
      return;
    }

    const leads = result.json?.leads || [];
    const updatedPoints = result.json?.new_points ?? result.json?.points ?? session.points;
    const updatedName = result.json?.name || session.name;

    setSession((prev) => ({
      ...prev,
      name: updatedName,
      points: updatedPoints,
      leads,
    }));

    if (leads.length === 0) {
      setStatusMessage("No leads found for this account.");
    } else {
      setStatusMessage(`Showing ${leads.length} lead(s).`);
      addToast("success", `Loaded ${leads.length} lead(s)`);
    }
  };

  const handleLogout = () => {
    setSession({ token: "", name: "", points: null, leads: [] });
    setUserId("");
    setPassword("");
    setStatusMessage("Login to view your leads.");
    addToast("info", "Logged out");
  };

  const handleCopyPhone = async (phone: string) => {
    if (!phone) {
      addToast("error", "Phone not available");
      return;
    }

    try {
      await navigator.clipboard.writeText(phone);
      addToast("success", "Phone copied to clipboard");
    } catch {
      addToast("error", "Failed to copy phone");
    }
  };

  const handleCall = (phone: string) => {
    if (!phone) {
      addToast("error", "Phone not available");
      return;
    }
    const digitsOnly = String(phone).replace(/\D/g, "");
    window.location.href = `tel:${digitsOnly}`;
  };

  /**
   * ✅ Blogger-style CUSTOM WhatsApp:
   * - After async deduction, use window.location.href (most reliable)
   *   because window.open can be blocked after async.
   */
  const handleWhatsAppCustom = async (lead: Lead) => {
    if (typeof session.points !== "number" || session.points < WHATSAPP_CUSTOM_COST) {
      addToast("error", `Need ${WHATSAPP_CUSTOM_COST} points for custom message`);
      return;
    }

    if (!lead.phone) {
      addToast("error", "Phone not available");
      return;
    }

    if (whatsappLockRef.current.has(lead.lead_id)) return;
    whatsappLockRef.current.add(lead.lead_id);

    try {
      const result = await postJsonStrict(MY_LEADS_API, {
        token: session.token,
        action: "wa_custom_deduct",
        cost: WHATSAPP_CUSTOM_COST,
        lead_id: lead.lead_id,
      });

      if (!result.ok) {
        throw new Error(result.error || result.json?.error || result.json?.message || "Points deduction failed");
      }

      const updatedPoints =
        result.json?.new_points ?? result.json?.points ?? (session.points - WHATSAPP_CUSTOM_COST);

      setSession((prev) => ({
        ...prev,
        points: updatedPoints,
      }));

      const message = lead.whatsapp_message?.trim() || "Hi";
      const waUrl = buildWaMeUrl(lead.phone, message);

      window.location.href = waUrl;
    } catch (err) {
      addToast("error", err instanceof Error ? err.message : "Points deduction failed");
    } finally {
      whatsappLockRef.current.delete(lead.lead_id);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !isLoading) {
      if (isRegisterMode) {
        handleRegister();
      } else {
        handleLogin();
      }
    }
  };

  const handleSendMessage = async () => {
    const text = chatInput;
    setChatInput("");
    await sendToMentor(text);
  };

  const handleChatKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const isLoggedIn = !!session.token;

  const sttSupported = useMemo(() => isSpeechRecognitionSupported(), []);

  const speak = (text: string) => {
    if (!ttsEnabled) return;
    if (typeof window === "undefined") return;
    if (!("speechSynthesis" in window)) return;

    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = chatLanguage;

      const voices = window.speechSynthesis.getVoices?.() || [];
      const preferred =
        voices.find((v) => v.lang === chatLanguage) ||
        voices.find((v) => v.lang?.startsWith(chatLanguage.split("-")[0])) ||
        null;
      if (preferred) utter.voice = preferred;

      window.speechSynthesis.speak(utter);
    } catch {
      // ignore
    }
  };

  const scrollChatToBottom = () => {
    setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
  };

  useEffect(() => {
    scrollChatToBottom();
  }, [chatMessages.length]);

  useEffect(() => {
    // Some browsers load voices async; poke it once.
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.getVoices?.();
    }
  }, []);

  const sendToMentor = async (text: string) => {
    const trimmed = String(text || "").trim();
    if (!trimmed) return;

    if (!isLoggedIn) {
      const botMsg: ChatMessage = {
        id: Date.now() + 1,
        sender: "bot",
        text: "Please login first. After login, I can coach you using your leads progress.",
      };
      setChatMessages((prev) => [...prev, botMsg]);
      speak(botMsg.text);
      return;
    }

    const userMessage: ChatMessage = { id: Date.now(), sender: "user", text: trimmed };
    setChatMessages((prev) => [...prev, userMessage]);
    scrollChatToBottom();

    const typingId = Date.now() + 2;
    setChatMessages((prev) => [...prev, { id: typingId, sender: "bot", text: "Thinking…" }]);
    scrollChatToBottom();

    const session_id = getOrCreateSessionId();

    const result = await postJsonStrict(MENTOR_CHAT_API, {
      token: session.token,
      session_id,
      message: trimmed,
      language: chatLanguage,
    });

    setChatMessages((prev) => prev.filter((m) => m.id !== typingId));

    if (!result.ok) {
      const errorMsg =
        result.error || result.json?.error || result.json?.message || "Mentor service is unavailable right now.";
      const botMsg: ChatMessage = { id: Date.now() + 3, sender: "bot", text: errorMsg };
      setChatMessages((prev) => [...prev, botMsg]);
      speak(botMsg.text);
      return;
    }

    const reply = String(result.json?.reply || "").trim() || "Okay. What do you want to do next?";
    const botMessage: ChatMessage = { id: Date.now() + 4, sender: "bot", text: reply };
    setChatMessages((prev) => [...prev, botMessage]);
    speak(reply);
  };

  const startListening = () => {
    setSttError(null);

    if (!sttSupported) {
      setSttError("Voice input is not supported in this browser. Please type your message.");
      return;
    }

    try {
      const Ctor = getSpeechRecognitionCtor();
      const recognition = new Ctor();
      recognitionRef.current = recognition;

      recognition.lang = chatLanguage;
      recognition.interimResults = true;
      recognition.continuous = false;

      recognition.onresult = (event: any) => {
        let transcript = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        latestInputRef.current = transcript;
        setChatInput(transcript);
      };

      recognition.onerror = (event: any) => {
        setIsListening(false);
        setSttError(event?.error ? `Voice error: ${event.error}` : "Voice error");
      };

      recognition.onend = () => {
        setIsListening(false);
        const finalText = (latestInputRef.current || "").trim();
        latestInputRef.current = "";
        if (finalText) {
          sendToMentor(finalText);
          setChatInput("");
        }
      };

      setIsListening(true);
      recognition.start();
    } catch (e: any) {
      setIsListening(false);
      setSttError(e?.message || "Unable to start voice input");
    }
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop?.();
    } catch {
      // ignore
    } finally {
      setIsListening(false);
    }
  };

  return (
    <div className="min-h-screen bg-black text-neutral-200 relative">
      <div className="pointer-events-none fixed inset-0 -z-10 [background:radial-gradient(60%_40%_at_50%_0%,rgba(184,255,44,0.18),transparent_60%),radial-gradient(40%_30%_at_100%_0%,rgba(184,255,44,0.14),transparent_60%),radial-gradient(35%_30%_at_0%_10%,rgba(158,234,31,0.12),transparent_50%)]" />

      <div className="fixed top-4 right-4 z-50 space-y-2">
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, x: 100 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 100 }}
            className={`rounded-xl border p-4 backdrop-blur min-w-[280px] ${
              toast.type === "success"
                ? "bg-lime-400/10 text-lime-300 border-lime-400/30"
                : toast.type === "error"
                ? "bg-red-500/10 text-red-400 border-red-500/30"
                : "bg-neutral-800/40 text-neutral-300 border-neutral-700"
            }`}
          >
            <div className="text-sm">{toast.message}</div>
          </motion.div>
        ))}
      </div>

      <div className="sticky top-0 z-40 border-b border-neutral-800/70 bg-black/70 backdrop-blur-md">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <h1 className="text-xl font-bold tracking-widest text-lime-400">TARA</h1>
          <div className="flex items-center gap-3">
            {isLoggedIn && (
              <>
                <span className="text-sm text-white font-semibold">{session.name}</span>
                <button
                  onClick={handleLogout}
                  className="inline-flex items-center gap-2 h-9 px-4 rounded-xl border border-neutral-700 text-neutral-300 hover:bg-neutral-800/60 transition text-sm"
                >
                  <LogOut className="h-4 w-4" />
                  Logout
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8 max-w-4xl">
        {!isLoggedIn ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="rounded-3xl border border-neutral-800 bg-neutral-900/40 p-8 backdrop-blur"
            onKeyPress={handleKeyPress}
          >
            <div className="mb-8 text-center">
              <h1 className="text-3xl font-bold text-lime-400 mb-2">TARA</h1>
              <p className="text-sm text-neutral-400">
                {isRegisterMode ? "Create your account" : "Login to access your leads"}
              </p>
            </div>

            <div className="space-y-4">
              {isRegisterMode && (
                <input
                  type="text"
                  placeholder="Enter your full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  disabled={isLoading}
                  className="h-12 w-full rounded-xl border border-neutral-700 bg-black/60 px-4 text-sm text-white placeholder-neutral-500 focus:border-lime-400 focus:outline-none disabled:opacity-50"
                />
              )}

              <input
                type="text"
                placeholder="Enter user id"
                autoComplete="username"
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                disabled={isLoading}
                className="h-12 w-full rounded-xl border border-neutral-700 bg-black/60 px-4 text-sm text-white placeholder-neutral-500 focus:border-lime-400 focus:outline-none disabled:opacity-50"
              />

              <input
                type="password"
                placeholder="Enter password"
                autoComplete={isRegisterMode ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLoading}
                className="h-12 w-full rounded-xl border border-neutral-700 bg-black/60 px-4 text-sm text-white placeholder-neutral-500 focus:border-lime-400 focus:outline-none disabled:opacity-50"
              />

              {isRegisterMode && (
                <input
                  type="password"
                  placeholder="Confirm password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={isLoading}
                  className="h-12 w-full rounded-xl border border-neutral-700 bg-black/60 px-4 text-sm text-white placeholder-neutral-500 focus:border-lime-400 focus:outline-none disabled:opacity-50"
                />
              )}

              <button
                onClick={isRegisterMode ? handleRegister : handleLogin}
                disabled={isLoading}
                className="w-full h-12 rounded-xl bg-lime-400 text-black font-semibold hover:bg-lime-300 disabled:opacity-50 disabled:cursor-not-allowed transition"
              >
                {isLoading
                  ? isRegisterMode
                    ? "Creating Account..."
                    : "Logging in..."
                  : isRegisterMode
                  ? "Sign Up"
                  : "Login"}
              </button>

              <div className="text-center">
                <button
                  onClick={() => {
                    setIsRegisterMode(!isRegisterMode);
                    setStatusMessage(isRegisterMode ? "Login to view your leads." : "Create a new account.");
                    setPassword("");
                    setConfirmPassword("");
                    setFullName("");
                  }}
                  disabled={isLoading}
                  className="text-sm text-lime-400 hover:text-lime-300 transition disabled:opacity-50"
                >
                  {isRegisterMode ? "Already have an account? Login" : "Don't have an account? Sign Up"}
                </button>
              </div>
            </div>
          </motion.div>
        ) : (
          <div>
            <div className="mb-6 flex items-center justify-between">
              <h2 className="text-2xl font-bold text-white">Your Leads</h2>
              <button
                onClick={() => loadMyLeads()}
                disabled={isLoadingLeads}
                className="inline-flex items-center gap-2 h-9 px-4 rounded-xl border border-lime-400/40 text-lime-300 hover:bg-lime-400/10 disabled:opacity-50 transition text-sm"
              >
                {isLoadingLeads ? "Loading..." : "Refresh"}
              </button>
            </div>

            <div className="mb-6 rounded-xl border border-neutral-700 bg-neutral-800/40 p-4 text-center text-sm text-neutral-300">
              {statusMessage}
            </div>

            <div className="space-y-6">
              {session.leads.map((lead) => {
                const waHiUrl = lead.phone ? buildWaMeUrl(lead.phone, "Hi") : "#";
                const isCustomLocked =
                  typeof session.points !== "number" || session.points < WHATSAPP_CUSTOM_COST;

                return (
                  <motion.div
                    key={lead.lead_id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6 backdrop-blur"
                  >
                    <div className="mb-4">
                      <h3 className="text-xl font-bold text-white mb-3">{lead.name}</h3>
                      <div className="flex flex-wrap gap-2">
                        <span className="inline-flex items-center rounded-full border border-lime-400/30 bg-lime-400/10 px-3 py-1 text-xs font-medium text-lime-300">
                          {lead.city}
                        </span>
                        <span className="inline-flex items-center rounded-full border border-neutral-700 bg-neutral-800/40 px-3 py-1 text-xs font-medium text-neutral-300">
                          {lead.category}
                        </span>
                      </div>
                    </div>

                    {lead.requirement && (
                      <div className="mb-3 rounded-xl border border-neutral-800 bg-black/40 p-4">
                        <div className="text-xs uppercase tracking-wider text-neutral-400 mb-1">Requirement</div>
                        <div className="text-sm text-neutral-200">{lead.requirement}</div>
                      </div>
                    )}

                    {lead.need && (
                      <div className="mb-4 rounded-xl border border-neutral-800 bg-black/40 p-4">
                        <div className="text-xs uppercase tracking-wider text-neutral-400 mb-1">Need / Pain</div>
                        <div className="text-sm text-neutral-200">{lead.need}</div>
                      </div>
                    )}

                    {lead.phone && (
                      <div className="border-t border-neutral-800 pt-4">
                        <div className="flex items-center gap-3 mb-4">
                          <Phone className="h-4 w-4 text-lime-300" />
                          <span className="text-white font-mono text-lg">{lead.phone}</span>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          <button
                            onClick={() => handleCopyPhone(lead.phone)}
                            className="inline-flex items-center justify-center h-10 w-10 rounded-xl border border-neutral-700 text-neutral-300 hover:bg-neutral-800/60 transition"
                          >
                            <Copy className="h-4 w-4" />
                          </button>

                          <button
                            onClick={() => handleCall(lead.phone)}
                            className="inline-flex items-center justify-center h-10 w-10 rounded-xl border border-neutral-700 text-neutral-300 hover:bg-neutral-800/60 transition"
                          >
                            <Phone className="h-4 w-4" />
                          </button>

                          <a
                            href={waHiUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center h-10 w-10 rounded-xl border border-lime-400/40 text-lime-300 hover:bg-lime-400/10 transition"
                          >
                            <MessageCircle className="h-4 w-4" />
                          </a>

                          <button
                            onClick={() => handleWhatsAppCustom(lead)}
                            disabled={isCustomLocked}
                            className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-lime-400 text-black hover:bg-lime-300 disabled:opacity-50 disabled:cursor-not-allowed transition text-sm font-semibold"
                          >
                            <MessageCircle className="h-4 w-4" />
                            Personalized Invite
                          </button>
                        </div>
                      </div>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <AnimatePresence>
        {isChatOpen && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="fixed bottom-24 right-4 w-96 h-[500px] bg-neutral-900 border border-neutral-800 rounded-2xl shadow-2xl flex flex-col z-50"
          >
            <div className="flex items-center justify-between p-4 border-b border-neutral-800">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-lime-400/20 flex items-center justify-center">
                  <Bot className="h-5 w-5 text-lime-400" />
                </div>
                <div>
                  <h3 className="text-white font-semibold">TARA Mentor</h3>
                  <p className="text-xs text-neutral-400">
                    {isLoggedIn ? "Ask about progress & next steps" : "Login to activate mentor"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="hidden sm:flex items-center gap-2">
                  <Languages className="h-4 w-4 text-neutral-400" />
                  <select
                    value={chatLanguage}
                    onChange={(e) => setChatLanguage(e.target.value as any)}
                    className="h-8 rounded-lg border border-neutral-700 bg-black/60 px-2 text-xs text-white focus:border-lime-400 focus:outline-none"
                    title="Language"
                  >
                    <option value="en-IN">EN</option>
                    <option value="hi-IN">HI</option>
                    <option value="te-IN">TE</option>
                  </select>
                </div>

                <button
                  onClick={() => setTtsEnabled((v) => !v)}
                  className="h-8 w-8 rounded-lg hover:bg-neutral-800 transition flex items-center justify-center"
                  title={ttsEnabled ? "Mute voice" : "Unmute voice"}
                >
                  {ttsEnabled ? (
                    <Volume2 className="h-4 w-4 text-neutral-300" />
                  ) : (
                    <VolumeX className="h-4 w-4 text-neutral-400" />
                  )}
                </button>

                <button
                  onClick={() => (isListening ? stopListening() : startListening())}
                  className={`h-8 w-8 rounded-lg transition flex items-center justify-center ${
                    isListening ? "bg-lime-400 text-black" : "hover:bg-neutral-800"
                  }`}
                  title={isListening ? "Stop listening" : "Voice input"}
                >
                  <Mic className="h-4 w-4" />
                </button>

                <button
                  onClick={() => setIsChatOpen(false)}
                  className="h-8 w-8 rounded-lg hover:bg-neutral-800 transition flex items-center justify-center"
                  title="Close"
                >
                  <X className="h-4 w-4 text-neutral-400" />
                </button>
              </div>
            </div>

            {/* ✅ FIX: Close motion.div properly (was </div></div>) */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {chatMessages.map((msg) => (
                <div key={msg.id} className={`flex ${msg.sender === "user" ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[80%] rounded-2xl px-4 py-2 ${
                      msg.sender === "user" ? "bg-lime-400 text-black" : "bg-neutral-800 text-neutral-200"
                    }`}
                  >
                    <p className="text-sm whitespace-pre-wrap">{msg.text}</p>
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <div className="p-4 border-t border-neutral-800">
              {sttError && (
                <div className="mb-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {sttError}
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder={isLoggedIn ? "Ask your mentor..." : "Login to chat..."}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyPress={handleChatKeyPress}
                  className="flex-1 h-10 rounded-xl border border-neutral-700 bg-black/60 px-4 text-sm text-white placeholder-neutral-500 focus:border-lime-400 focus:outline-none"
                />
                <button
                  onClick={handleSendMessage}
                  disabled={!chatInput.trim()}
                  className="h-10 w-10 rounded-xl bg-lime-400 text-black hover:bg-lime-300 disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center justify-center"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <button
        onClick={() => setIsChatOpen(!isChatOpen)}
        className="fixed bottom-4 right-4 h-14 w-14 rounded-full bg-lime-400 text-black hover:bg-lime-300 transition shadow-lg flex items-center justify-center z-50"
      >
        {isChatOpen ? <X className="h-6 w-6" /> : <Bot className="h-6 w-6" />}
      </button>
    </div>
  );
};

export default LeadsPage;
