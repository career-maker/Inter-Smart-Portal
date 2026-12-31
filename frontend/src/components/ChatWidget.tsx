"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  X, Send, AlertCircle, RotateCcw, Palmtree, BarChart3, Users, FolderOpen,
  MessageCircleQuestion, CalendarPlus, Hand,
} from "lucide-react";
import { CheckCircle23D, Clock3D } from "@/components/ui/icons3d";

const QUICK_ICONS: Record<string, React.ComponentType<{ className?: string }>> = { Palmtree, BarChart3, Users, FolderOpen };
import api from "@/services/api";
import { Portal } from "@/components/ui/portal";
import { useAuthStore } from "@/store/auth";

interface Message {
  id: string;
  sender: "user" | "bot";
  text: string;
  timestamp: Date;
}

const PRE_QUESTIONS = [
  { text: "Who is on leave today?", icon: "Palmtree" },
  { text: "What is my leave status & balance?", icon: "BarChart3" },
  { text: "Who are the team leads?", icon: "Users" },
  { text: "When is our next company holiday?", icon: "Palmtree" },
  { text: "What projects am I working on?", icon: "FolderOpen" },
];

/**
 * Lightweight inline markdown parser for bot messages.
 * Styled in Inter Smart Light Theme matching the Birthday Wish Drawer.
 */
function FormattedMessage({ text }: { text: string }) {
  const lines = text.split("\n");

  const parseInline = (lineText: string) => {
    // Matches [Label](url), **bold**, `code`
    const tokenRegex = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g;
    const parts = lineText.split(tokenRegex);

    return parts.map((part, idx) => {
      if (part.startsWith("[") && part.includes("](") && part.endsWith(")")) {
        const match = part.match(/\[([^\]]+)\]\(([^)]+)\)/);
        if (match) {
          const [, label, url] = match;
          return (
            <Link
              key={idx}
              href={url}
              className="text-[var(--portal-primary-color)] font-semibold underline underline-offset-2 hover:text-[var(--portal-hover-color)] transition-colors mx-0.5"
            >
              {label}
            </Link>
          );
        }
      }
      if (part.startsWith("**") && part.endsWith("**")) {
        return (
          <strong key={idx} className="font-bold text-slate-900">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith("`") && part.endsWith("`")) {
        return (
          <code
            key={idx}
            className="bg-purple-50 text-[var(--portal-primary-color)] border border-purple-100 px-1.5 py-0.5 mx-0.5 rounded text-xs font-mono"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <span key={idx} className="text-slate-800">{part}</span>;
    });
  };

  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-800">
      {lines.map((line, lineIdx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={lineIdx} className="h-1.5" />;
        }

        const isBullet = trimmed.startsWith("- ") || trimmed.startsWith("• ") || trimmed.startsWith("* ") || /^\d+\.\s/.test(trimmed);

        if (isBullet) {
          const cleaned = trimmed.replace(/^([-•*]|\d+\.)\s*/, "");
          return (
            <div key={lineIdx} className="flex items-start gap-2 pl-1">
              <span className="text-[var(--portal-primary-color)] font-bold select-none text-base leading-tight">•</span>
              <div className="flex-1 font-normal text-slate-800">{parseInline(cleaned)}</div>
            </div>
          );
        }

        return (
          <p key={lineIdx} className="font-normal m-0 text-slate-800">
            {parseInline(line)}
          </p>
        );
      })}
    </div>
  );
}

export default function ChatWidget({ onGestures }: { onGestures: () => void }) {
  const pathname = usePathname();
  // Phones: everyone who applies for leave gets the bar at the bottom instead of floating buttons. The chat page has its own message box there.
  const role = useAuthStore((s) => s.user?.role);
  const hasDock = !!role && role !== "Super Admin";
  const [isOpen, setIsOpen] = useState(false);
  const [isSidePopupOpen, setIsSidePopupOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      sender: "bot",
      text: "Hello! I am your AI Portal Assistant. Ask me anything about leaves, project teams, department leads, holidays, attendance, or tasks!",
      timestamp: new Date(),
    },
  ]);
  const [inputValue, setInputValue] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [quotaError, setQuotaError] = useState<{
    message: string;
    resetTime?: string;
    retrySeconds?: number;
  } | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);

  // Monitor DOM for side popups / slide-over drawers / modals to hide floating launcher
  useEffect(() => {
    const checkPopups = () => {
      const hasPopup = Boolean(
        document.body.classList.contains("side-popup-open") ||
        document.querySelector('[data-side-popup="true"]') ||
        document.querySelector('#employee-id-drawer') ||
        document.querySelector('.fixed.inset-y-0.right-0:not([data-chat-widget="true"])') ||
        document.querySelector('[role="dialog"]')
      );
      setIsSidePopupOpen(hasPopup);
    };

    checkPopups();
    const observer = new MutationObserver(checkPopups);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "data-side-popup", "data-state"],
    });

    return () => observer.disconnect();
  }, []);

  // Live countdown timer for rate limit / quota reset
  useEffect(() => {
    if (countdown === null || countdown <= 0) return;

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [countdown]);

  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [isOpen, messages, isLoading, quotaError]);

  // Handle ESC key to close drawer
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const scrollToBottom = () => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const handleResetChat = () => {
    setMessages([
      {
        id: "welcome",
        sender: "bot",
        text: "Hello! I am your AI Portal Assistant. Ask me anything about leaves, project teams, department leads, holidays, attendance, or tasks!",
        timestamp: new Date(),
      },
    ]);
    setErrorMsg("");
    setQuotaError(null);
    setCountdown(null);
  };

  const handleSend = async (text: string) => {
    if (!text.trim() || isLoading) return;

    const userMsg: Message = {
      id: Math.random().toString(),
      sender: "user",
      text: text.trim(),
      timestamp: new Date(),
    };

    // Extract recent history (exclude welcome greeting, last 8 messages)
    const historyPayload = messages
      .filter((msg) => msg.id !== "welcome")
      .slice(-8)
      .map((msg) => ({
        sender: msg.sender,
        text: msg.text,
      }));

    setMessages((prev) => [...prev, userMsg]);
    setInputValue("");
    setIsLoading(true);
    setErrorMsg("");
    if (countdown === 0) {
      setQuotaError(null);
      setCountdown(null);
    }

    try {
      const res = await api.post("/chat", {
        message: text.trim(),
        history: historyPayload,
      });

      const replyText = res.data?.reply || "I didn't receive a response. Please try again.";
      const botMsg: Message = {
        id: Math.random().toString(),
        sender: "bot",
        text: replyText,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, botMsg]);
      setQuotaError(null);
      setCountdown(null);
    } catch (e: any) {
      console.error("Chat error:", e?.response?.data ?? e?.message ?? e);
      const data = e.response?.data;
      const backendMsg = data?.message || data?.error || e.message;
      const httpStatus = e.response?.status;

      // Detect quota limit or rate limit errors
      const isQuota =
        httpStatus === 429 ||
        data?.error_type === "quota_exceeded" ||
        /quota/i.test(backendMsg || "") ||
        /rate-?limit/i.test(backendMsg || "") ||
        /resource_exhausted/i.test(backendMsg || "") ||
        /retry in/i.test(backendMsg || "");

      if (isQuota) {
        let retrySec = data?.retry_after_seconds;
        let resetTime = data?.reset_time;

        // Fallback regex parsing if raw message from older backend or direct Google API error
        if (!retrySec) {
          const match = (backendMsg || "").match(/retry in\s+([0-9]+(?:\.[0-9]+)?)\s*s/i);
          if (match) {
            retrySec = Math.ceil(parseFloat(match[1]));
          }
        }

        if (!resetTime && retrySec) {
          const resetDate = new Date(Date.now() + retrySec * 1000);
          resetTime =
            resetDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) +
            " IST";
        } else if (!resetTime) {
          const resetDate = new Date(Date.now() + 60 * 1000);
          resetTime =
            resetDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) +
            " IST";
          retrySec = 60;
        }

        setQuotaError({
          message: "Your chat sending limit is reached.",
          resetTime: resetTime,
          retrySeconds: retrySec,
        });
        setCountdown(retrySec);
        setErrorMsg("");
      } else {
        setQuotaError(null);
        setCountdown(null);
        setErrorMsg(
          backendMsg
            ? `Error (${httpStatus || 500}): ${backendMsg}`
            : "Could not connect to the AI assistant. Please try again in a moment."
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      {hasDock && !isOpen && !isSidePopupOpen && !pathname?.startsWith("/chat") && (
        <nav aria-label="Quick actions" className="phone-dock fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          <Link href="/leaves/apply" aria-current={pathname === "/leaves/apply" ? "page" : undefined}>
            <CalendarPlus aria-hidden="true" /> Apply Leave
          </Link>
          <button type="button" onClick={onGestures}>
            <Hand aria-hidden="true" /> Gestures
          </button>
          <button type="button" data-chat-launcher="true" onClick={() => setIsOpen(true)}>
            <MessageCircleQuestion aria-hidden="true" /> Help chat
          </button>
        </nav>
      )}
      {/* Floating Action Launcher Button (Hidden when chat is open or any side popup is open) */}
      {!isOpen && !isSidePopupOpen && (
        <button
          data-chat-launcher="true"
          onClick={() => setIsOpen(true)}
          aria-label="Toggle Portal AI Assistant"
          className={`${hasDock ? "hidden md:flex" : "flex"} fixed bottom-11 right-3 md:bottom-6 md:right-6 z-40 items-center justify-center w-12 h-12 rounded-full bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50 active:scale-95 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_4px_12px_-4px_rgba(0,0,0,0.12)] transition-colors cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--portal-primary-color)]`}
          title="Portal AI Assistant"
        >
          <MessageCircleQuestion aria-hidden="true" className="w-5 h-5" strokeWidth={1.5} />
        </button>
      )}

      {/* Side Popup Drawer (Matching Birthday Wish Drawer styling & light theme) */}
      {isOpen && (
        <Portal>
          <div className="fixed inset-0 z-[99999] overflow-hidden font-sans">
            {/* Backdrop */}
            <div
              onClick={() => setIsOpen(false)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
            />

            {/* Drawer Container */}
            <div
              data-chat-widget="true"
              id="chat-widget-drawer"
              className="fixed inset-y-0 right-0 w-full sm:w-[460px] max-w-full bg-white shadow-2xl flex flex-col justify-between border-l border-slate-200 z-[99999] animate-in slide-in-from-right duration-300"
            >
            {/* Header with Royal Purple gradient accent */}
            <div className="relative px-5 py-4 border-b border-slate-100 bg-gradient-to-b from-purple-50/80 to-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="relative flex items-center justify-center w-10 h-10 shrink-0">
                  <img
                    src="/chatbot.png"
                    alt="AI Bot"
                    className="w-full h-full object-contain drop-shadow-sm"
                  />
                  <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-500 rounded-full border-2 border-white"></span>
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900 flex items-center gap-1.5 m-0 leading-tight">
                    Portal Assistant

                  </h3>
                  <p className="text-xs text-slate-500 font-normal m-0">
                    Powered by Gemini AI • Live Data
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={handleResetChat}
                  title="Clear conversation"
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setIsOpen(false)}
                  title="Close chat"
                  className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Messages & Suggestions scrollable content */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50/60">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-2.5 max-w-[92%] ${
                    msg.sender === "user" ? "ml-auto flex-row-reverse" : ""
                  }`}
                >
                  {msg.sender === "bot" && (
                    <div className="flex items-center justify-center w-7 h-7 shrink-0 select-none self-start mt-1">
                      <img
                        src="/chatbot.png"
                        alt="Bot"
                        className="w-full h-full object-contain drop-shadow-xs"
                      />
                    </div>
                  )}

                  <div
                    className={`p-3.5 rounded-2xl text-sm leading-relaxed ${
                      msg.sender === "user"
                        ? "bg-[var(--portal-primary-color)] text-white rounded-tr-none shadow-sm font-normal"
                        : "bg-white text-slate-800 border border-slate-200/90 rounded-tl-none shadow-xs font-normal"
                    }`}
                  >
                    {msg.sender === "bot" ? (
                      <FormattedMessage text={msg.text} />
                    ) : (
                      <p className="m-0 text-white font-normal">
                        {msg.text}
                      </p>
                    )}
                  </div>
                </div>
              ))}

              {/* Suggestions segment */}
              {!isLoading && messages[messages.length - 1]?.sender === "bot" && (
                <div className="pt-2 pl-9 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 m-0">
                    Quick Questions
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {PRE_QUESTIONS.map((q, idx) => (
                      <button
                        key={idx}
                        onClick={() => handleSend(q.text)}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white hover:bg-purple-50 text-slate-700 hover:text-[var(--portal-primary-color)] border border-slate-200 hover:border-[var(--portal-primary-color)]/40 rounded-full transition shadow-xs active:scale-95 cursor-pointer text-left"
                      >
                        {(() => { const Icon = QUICK_ICONS[q.icon] || Palmtree; return <Icon className="w-4 h-4 shrink-0" />; })()}
                        <span>{q.text}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Loading Indicator */}
              {isLoading && (
                <div className="flex gap-2.5 max-w-[85%] items-center">
                  <div className="flex items-center justify-center w-7 h-7 shrink-0">
                    <img
                      src="/chatbot.png"
                      alt="Bot"
                      className="w-full h-full object-contain animate-bounce drop-shadow-xs"
                    />
                  </div>
                  <div className="bg-white border border-slate-200/90 p-3 rounded-2xl rounded-tl-none flex items-center gap-1.5 shadow-xs">
                    <span className="w-2 h-2 rounded-full bg-[var(--portal-primary-color)] animate-bounce [animation-delay:-0.3s]"></span>
                    <span className="w-2 h-2 rounded-full bg-[var(--portal-primary-color)] animate-bounce [animation-delay:-0.15s]"></span>
                    <span className="w-2 h-2 rounded-full bg-[var(--portal-primary-color)] animate-bounce"></span>
                    <span className="text-xs ml-1.5 font-medium text-slate-500">Thinking...</span>
                  </div>
                </div>
              )}

              {/* Quota limit error message or general error */}
              {quotaError ? (
                <div
                  className={`p-4 rounded-2xl border transition duration-300 animate-in fade-in ${
                    countdown === 0
                      ? "bg-emerald-50/90 border-emerald-200 text-emerald-900"
                      : "bg-amber-50/90 border-amber-200 text-amber-900"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        countdown === 0
                          ? "bg-emerald-100 text-emerald-600 border border-emerald-200"
                          : "bg-amber-100 text-amber-600 border border-amber-200"
                      }`}
                    >
                      {countdown === 0 ? (
                        <CheckCircle23D data-tile="" className="w-4 h-4" />
                      ) : (
                        <Clock3D data-tile="" className="w-4 h-4" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-bold uppercase tracking-wider m-0">
                        {countdown === 0
                          ? "Sending Quota Reset"
                          : "Chat Sending Limit Reached"}
                      </h4>
                      <p className="text-xs mt-1 leading-relaxed m-0 opacity-90">
                        {countdown === 0
                          ? "Your sending limit has reset! You can send your next question now."
                          : "You have reached the temporary AI message sending limit. Please wait for the quota to reset."}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-semibold">
                        {quotaError.resetTime && (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/95 border border-slate-200/80 shadow-2xs">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                countdown === 0
                                  ? "bg-emerald-500"
                                  : "bg-amber-500 animate-pulse"
                              }`}
                            ></span>
                            <span>Next Reset: {quotaError.resetTime}</span>
                          </span>
                        )}

                        {countdown !== null && (
                          <span
                            className={`px-2.5 py-1 rounded-lg border shadow-2xs ${
                              countdown === 0
                                ? "bg-emerald-100/90 border-emerald-200 text-emerald-800"
                                : "bg-white/95 border-amber-200 text-amber-700 font-medium"
                            }`}
                          >
                            {countdown > 0
                              ? `Ready in ${countdown}s`
                              : "Ready to send"}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : errorMsg ? (
                <div className="flex gap-2 p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs items-start animate-in fade-in">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                  <span>{errorMsg}</span>
                </div>
              ) : null}

              <div ref={chatEndRef} />
            </div>

            {/* Bottom input area */}
            <div className="p-3.5 sm:p-4 bg-white border-t border-slate-200">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend(inputValue);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder={
                    countdown !== null && countdown > 0
                      ? `Limit reached. Resets in ${countdown}s...`
                      : "Ask about leaves, projects, leads, attendance..."
                  }
                  disabled={isLoading}
                  className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-[var(--portal-primary-color)] focus:ring-1 focus:ring-[var(--portal-primary-color)] transition disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={isLoading || !inputValue.trim() || (countdown !== null && countdown > 0)}
                  className="flex items-center justify-center w-10 h-10 rounded-xl bg-[var(--portal-primary-color)] hover:bg-[var(--portal-hover-color)] text-white transition disabled:opacity-40 disabled:hover:bg-[var(--portal-primary-color)] select-none active:scale-95 shrink-0 cursor-pointer shadow-sm font-medium"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </Portal>
      )}
      {/* Hide Chatbot Launcher whenever any side popup or modal is open */}
      <style>{`
        body.side-popup-open [data-chat-launcher="true"],
        body.side-popup-open [aria-label="Toggle Portal AI Assistant"],
        body:has([data-side-popup="true"]) [data-chat-launcher="true"],
        body:has([data-side-popup="true"]) [aria-label="Toggle Portal AI Assistant"],
        body:has(#employee-id-drawer) [data-chat-launcher="true"],
        body:has(#employee-id-drawer) [aria-label="Toggle Portal AI Assistant"],
        body:has([role="dialog"]) [data-chat-launcher="true"],
        body:has([role="dialog"]) [aria-label="Toggle Portal AI Assistant"],
        body:has(.fixed.inset-y-0.right-0:not([data-chat-widget="true"])) [data-chat-launcher="true"],
        body:has(.fixed.inset-y-0.right-0:not([data-chat-widget="true"])) [aria-label="Toggle Portal AI Assistant"] {
          display: none !important;
          opacity: 0 !important;
          pointer-events: none !important;
          visibility: hidden !important;
        }
      `}</style>
    </>
  );
}
