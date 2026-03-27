'use client';

import { useState, useRef, useEffect, useCallback, memo, type ReactNode } from 'react';
import { chat, type Message, type PendingResponse, type CommandResponse } from '@/lib/api';
import { useT } from '@/components/I18nProvider';
import type { MessageKey } from '@/lib/i18n';

interface ChatWindowProps {
  onCreditsUpdate: (credits: number) => void;
}

/* ── Slash command registry ── */

interface SlashCommand {
  name: string;
  description: string;
  args?: string;
  clientOnly?: boolean;
}

const SLASH_COMMANDS: SlashCommand[] = [
  { name: 'new', description: 'Clear chat and start fresh', clientOnly: true },
  { name: 'reset', description: 'Clear chat and start fresh', clientOnly: true },
  { name: 'status', description: 'Show container and session info' },
  { name: 'compact', description: 'Compact the AI conversation context' },
  { name: 'think', description: 'Set thinking level', args: '<off|low|medium|high>' },
  { name: 'verbose', description: 'Toggle verbose output', args: '<on|off>' },
  { name: 'usage', description: 'Set token usage display', args: '<off|tokens|full>' },
  { name: 'restart', description: 'Restart your AI container' },
];

/* ── Pure render helpers (outside component for memo stability) ── */

function renderInlineMarkdown(text: string): ReactNode[] {
  // Order matters: code first, then bold-italic, bold, italic
  const pattern = /(`[^`\n]+`)|\*\*\*(.+?)\*\*\*|\*\*(.+?)\*\*|\*([^*\n]+?)\*/g;
  const result: ReactNode[] = [];
  let lastIndex = 0;
  let idx = 0;

  for (const match of text.matchAll(pattern)) {
    const matchIndex = match.index ?? 0;

    if (matchIndex > lastIndex) {
      result.push(<span key={idx++} className="whitespace-pre-wrap">{text.slice(lastIndex, matchIndex)}</span>);
    }

    if (match[1]) {
      result.push(
        <code
          key={idx++}
          className="px-1.5 py-0.5 rounded-md bg-user-bg border border-border text-[0.9em] font-mono font-medium"
        >
          {match[1].slice(1, -1)}
        </code>
      );
    } else if (match[2]) {
      result.push(<strong key={idx++}><em>{match[2]}</em></strong>);
    } else if (match[3]) {
      result.push(<strong key={idx++}>{match[3]}</strong>);
    } else if (match[4]) {
      result.push(<em key={idx++}>{match[4]}</em>);
    }

    lastIndex = matchIndex + match[0].length;
  }

  if (lastIndex < text.length) {
    result.push(<span key={idx++} className="whitespace-pre-wrap">{text.slice(lastIndex)}</span>);
  }

  return result.length > 0 ? result : [<span key="plain" className="whitespace-pre-wrap">{text}</span>];
}

/* ── Code block with copy button ── */

function CodeBlock({ language, code }: { language: string; code: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="my-2 rounded-xl overflow-hidden bg-code-bg relative group">
      <div className="flex items-center justify-between px-3 py-1.5">
        {language ? (
          <span className="text-[11px] font-medium tracking-wide uppercase text-code-text/50">
            {language}
          </span>
        ) : (
          <span />
        )}
        <button
          onClick={handleCopy}
          className="text-[11px] font-medium text-code-text/40 hover:text-code-text/80 transition-colors px-2 py-0.5 rounded-md hover:bg-white/10"
        >
          {copied ? t('chat.copied') : t('chat.copy')}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 pb-3 text-[13px] leading-relaxed font-mono text-code-text">
        <code>{code.replace(/\n$/, '')}</code>
      </pre>
    </div>
  );
}

function renderMessageContent(content: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  const fenceRegex = /```([a-zA-Z0-9_-]+)?\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let blockKey = 0;

  for (const match of content.matchAll(fenceRegex)) {
    const full = match[0];
    const language = match[1] ?? '';
    const code = match[2] ?? '';
    const index = match.index ?? 0;

    if (index > lastIndex) {
      const textChunk = content.slice(lastIndex, index);
      if (textChunk.trim().length > 0) {
        blocks.push(
          <p key={`text-${blockKey++}`} className="whitespace-pre-wrap">
            {renderInlineMarkdown(textChunk)}
          </p>
        );
      }
    }

    blocks.push(
      <CodeBlock key={`code-${blockKey++}`} language={language} code={code} />
    );

    lastIndex = index + full.length;
  }

  if (lastIndex < content.length) {
    const tail = content.slice(lastIndex);
    if (tail.trim().length > 0) {
      blocks.push(
        <p key={`text-${blockKey++}`} className="whitespace-pre-wrap">
          {renderInlineMarkdown(tail)}
        </p>
      );
    }
  }

  if (blocks.length === 0) {
    return [
      <p key="plain" className="whitespace-pre-wrap">
        {renderInlineMarkdown(content)}
      </p>,
    ];
  }

  return blocks;
}

/* ── Memoized message bubble ── */

const MessageBubble = memo(function MessageBubble({ msg }: { msg: Message }) {
  const isUser = msg.role === 'user';
  const isSystem = msg.role === 'system';

  if (isSystem) {
    return (
      <div className="flex justify-center animate-slide-up">
        <div className="max-w-[90%] sm:max-w-[75%] px-4 py-2.5 text-[13px] leading-relaxed bg-amber-500/10 text-text border border-amber-500/20 rounded-xl">
          <div className="flex items-start gap-2">
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 text-amber-500 shrink-0 mt-0.5">
              <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a.75.75 0 000 1.5h.253a.25.25 0 01.244.304l-.459 2.066A1.75 1.75 0 0010.747 15H11a.75.75 0 000-1.5h-.253a.25.25 0 01-.244-.304l.459-2.066A1.75 1.75 0 009.253 9H9z" clipRule="evenodd" />
            </svg>
            <pre className="whitespace-pre-wrap font-mono text-[13px] overflow-x-auto">{msg.content}</pre>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex items-end gap-2 animate-slide-up ${isUser ? 'justify-end' : 'justify-start'}`}
    >
      {!isUser && <MascotBadge />}
      <div
        className={`max-w-[82%] sm:max-w-[70%] px-4 py-2.5 text-[15px] leading-relaxed overflow-hidden ${isUser
            ? 'bg-user-bg text-text rounded-2xl rounded-ee-sm border border-border'
            : 'bg-surface text-text rounded-2xl rounded-es-sm border border-border shadow-sm'
          }`}
      >
        <div dir="auto" className="space-y-2">{renderMessageContent(msg.content)}</div>
      </div>
    </div>
  );
});

/* ── Small mascot icon for assistant messages ── */

function MascotBadge() {
  return (
    <div className="w-7 h-7 rounded-full bg-user-bg border border-border flex items-center justify-center shrink-0">
      <svg viewBox="0 0 100 100" width={16} height={16} fill="none">
        <circle cx="50" cy="52" r="32" className="fill-user-bg" />
        <ellipse cx="39" cy="48" rx="5" ry="5.5" className="fill-muted" />
        <circle cx="37.5" cy="46.5" r="1.8" fill="#FFFFFF" />
        <ellipse cx="61" cy="48" rx="5" ry="5.5" className="fill-muted" />
        <circle cx="59.5" cy="46.5" r="1.8" fill="#FFFFFF" />
        <path d="M43 58 Q50 65 57 58" className="stroke-muted" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      </svg>
    </div>
  );
}

/* ── Main component ── */

const STORAGE_KEY = 'luma-chat-messages';

const SUGGESTION_KEYS: MessageKey[] = ['chat.suggestion1', 'chat.suggestion2', 'chat.suggestion3'];

export default function ChatWindow({ onCreditsUpdate }: ChatWindowProps) {
  const t = useT();
  const [messages, setMessages] = useState<Message[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { }
    return [];
  });
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingBanner, setPendingBanner] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(-1);
  const [slashFiltered, setSlashFiltered] = useState<SlashCommand[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Streaming perf refs
  const deltaBufferRef = useRef('');
  const rafIdRef = useRef<number>(0);
  const isStreamingRef = useRef(false);

  // Persist messages to localStorage (skip during streaming — too many updates)
  useEffect(() => {
    if (isStreamingRef.current) return;
    if (messages.length > 0) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(messages)); } catch { }
    } else {
      try { localStorage.removeItem(STORAGE_KEY); } catch { }
    }
  }, [messages]);

  // Recover pending response on mount
  useEffect(() => {
    let cancelled = false;

    async function checkPending() {
      try {
        const res: PendingResponse = await chat.getPending();
        if (cancelled || !res.pending || !res.id) return;

        if (res.status === 'streaming') {
          setPendingBanner(t('chat.pendingBanner'));
          // Poll until completed
          const poll = async () => {
            for (let i = 0; i < 150; i++) { // up to 5 min
              if (cancelled) return;
              await new Promise(r => setTimeout(r, 2000));
              const check: PendingResponse = await chat.getPending();
              if (cancelled) return;
              if (!check.pending || check.status !== 'streaming') {
                if (check.status === 'completed' && check.content && check.id) {
                  setMessages(prev => [
                    ...prev,
                    ...(check.userMessage ? [{ role: 'user' as const, content: check.userMessage }] : []),
                    { role: 'assistant' as const, content: check.content! },
                  ]);
                  if (typeof check.credits === 'number') onCreditsUpdate(check.credits);
                  await chat.ackPending(check.id);
                }
                setPendingBanner(null);
                return;
              }
            }
            setPendingBanner(null);
          };
          await poll();
        } else if (res.status === 'completed' && res.content) {
          setMessages(prev => [
            ...prev,
            ...(res.userMessage ? [{ role: 'user' as const, content: res.userMessage }] : []),
            { role: 'assistant' as const, content: res.content! },
          ]);
          if (typeof res.credits === 'number') onCreditsUpdate(res.credits);
          await chat.ackPending(res.id!);
        } else if (res.status === 'failed' && res.id) {
          await chat.ackPending(res.id);
        }
      } catch { }
    }

    checkPending();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Scroll to bottom for non-streaming events (user sends message, page load)
  useEffect(() => {
    if (!isStreamingRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading]);

  const resizeTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
  };

  // Slash command autocomplete filtering
  useEffect(() => {
    if (input.startsWith('/')) {
      const afterSlash = input.slice(1);
      const parts = afterSlash.split(/\s/);
      const query = parts[0].toLowerCase();
      const hasArgs = parts.length > 1; // user typed a space after the command name

      // If the user typed an exact command name + space, they're entering args — hide popup
      const exactMatch = SLASH_COMMANDS.find(c => c.name === query);
      if (exactMatch && hasArgs) {
        setSlashFiltered([]);
        setSlashIndex(-1);
      } else {
        const filtered = SLASH_COMMANDS.filter(c => c.name.startsWith(query));
        setSlashFiltered(filtered);
        setSlashIndex(prev => (prev >= filtered.length ? Math.max(0, filtered.length - 1) : prev < 0 ? 0 : prev));
      }
    } else {
      setSlashFiltered([]);
      setSlashIndex(-1);
    }
  }, [input]);

  const acceptSlashCommand = (cmd: SlashCommand) => {
    setInput(`/${cmd.name}${cmd.args ? ' ' : ''}`);
    setSlashFiltered([]);
    setSlashIndex(-1);
    textareaRef.current?.focus();
  };

  const flushDeltas = useCallback(() => {
    rafIdRef.current = 0;
    const buffered = deltaBufferRef.current;
    if (!buffered) return;
    deltaBufferRef.current = '';

    setMessages(prev => {
      const next = [...prev];
      const lastIndex = next.length - 1;

      if (lastIndex >= 0 && next[lastIndex].role === 'assistant') {
        next[lastIndex] = {
          ...next[lastIndex],
          content: next[lastIndex].content + buffered,
        };
      } else {
        next.push({ role: 'assistant', content: buffered });
      }

      return next;
    });

    // Instant scroll during streaming (nested rAF to run after React paint)
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
    });
  }, []);

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || loading) return;

    setError(null);
    setInput('');
    setSlashFiltered([]);
    setSlashIndex(-1);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    // ── Slash command intercept ──
    const slashMatch = text.match(/^\/(\S+)(?:\s+(.*))?$/);
    if (slashMatch) {
      const cmd = slashMatch[1].toLowerCase();
      const args = slashMatch[2]?.trim() || '';

      // Client-only commands
      if (cmd === 'new' || cmd === 'reset') {
        setMessages([]);
        try { localStorage.removeItem(STORAGE_KEY); } catch { }
        return;
      }

      // API commands
      const userMsg: Message = { role: 'user', content: text };
      setMessages(prev => [...prev, userMsg]);
      setLoading(true);

      try {
        const res: CommandResponse = await chat.command(cmd, args || undefined);
        const output = res.ok ? (res.output || 'Done.') : (res.error || 'Command failed.');
        setMessages(prev => [...prev, { role: 'system', content: output }]);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Command failed';
        setMessages(prev => [...prev, { role: 'system', content: `Error: ${msg}` }]);
      } finally {
        setLoading(false);
      }
      return;
    }

    // ── Normal chat message ──
    const userMsg: Message = { role: 'user', content: text };
    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);

    setLoading(true);
    isStreamingRef.current = true;

    // Filter out system messages before sending to AI
    const aiMessages = updatedMessages.filter(m => m.role !== 'system');

    try {
      const response = await chat.sendStream(aiMessages, (delta) => {
        if (!delta) return;

        deltaBufferRef.current += delta;

        // Schedule a single flush per animation frame
        if (!rafIdRef.current) {
          rafIdRef.current = requestAnimationFrame(flushDeltas);
        }
      });

      // Cancel pending rAF and flush any remaining buffer
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      flushDeltas();

      // If no deltas came through but we got a content response
      if (response.content) {
        setMessages(prev => {
          const last = prev[prev.length - 1];
          if (last?.role === 'assistant' && last.content) return prev;
          return [...prev, { role: 'assistant', content: response.content }];
        });
      }

      if (typeof response.credits === 'number') {
        onCreditsUpdate(response.credits);
      }

      // Persist after stream completes
      setMessages(prev => {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prev)); } catch { }
        return prev;
      });
    } catch (err: unknown) {
      // Cancel pending rAF on error
      if (rafIdRef.current) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
      // Flush any buffered content so partial response is visible
      flushDeltas();

      const msg = err instanceof Error ? err.message : 'Something went wrong';
      setError(msg);
    } finally {
      isStreamingRef.current = false;
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Slash command autocomplete navigation
    if (slashFiltered.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex(prev => (prev + 1) % slashFiltered.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex(prev => (prev - 1 + slashFiltered.length) % slashFiltered.length);
        return;
      }
      if (e.key === 'Tab') {
        // Tab always autocompletes the selected command
        if (slashIndex >= 0 && slashIndex < slashFiltered.length) {
          e.preventDefault();
          acceptSlashCommand(slashFiltered[slashIndex]);
          return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSlashFiltered([]);
        setSlashIndex(-1);
        return;
      }
    }

    // Enter always submits (autocomplete popup is hidden once args are being typed)
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden">
      {/* Pending recovery banner */}
      {pendingBanner && (
        <div className="px-4 py-2 bg-accent-light/50 text-center text-sm font-medium text-text animate-pulse">
          {pendingBanner}
        </div>
      )}

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6 space-y-3">
        {/* Empty state */}
        {messages.length === 0 && !loading && (
          <div className="flex items-center justify-center h-full">
            <div className="text-center px-6">
              <div className="mb-4">
                <img
                  src="/sleepingCapy.png"
                  alt="Sleeping Luma"
                  className="w-24 h-24 mx-auto drop-shadow-md"
                  draggable={false}
                />
              </div>
              <h2 className="text-lg font-semibold text-text mb-1">{t('chat.emptyTitle')}</h2>
              <p className="text-sm text-muted leading-relaxed max-w-[260px] mx-auto mb-5">
                {t('chat.emptyDesc')}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {SUGGESTION_KEYS.map((key) => (
                  <button
                    key={key}
                    onClick={() => setInput(t(key))}
                    className="border border-border rounded-xl px-4 py-2 hover:bg-surface active:scale-[0.97] cursor-pointer text-sm text-muted transition-all"
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Messages */}
        {messages.map((msg, i) => (
          <MessageBubble key={i} msg={msg} />
        ))}

        {/* Typing indicator */}
        {loading && (
          <div className="flex items-end gap-2 justify-start animate-slide-up">
            <MascotBadge />
            <div className="bg-surface rounded-2xl rounded-es-sm px-5 py-3.5 border border-border shadow-sm">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 bg-muted/40 rounded-full animate-boop" />
                <span className="w-2 h-2 bg-muted/60 rounded-full animate-boop" style={{ animationDelay: '0.15s' }} />
                <span className="w-2 h-2 bg-muted/40 rounded-full animate-boop" style={{ animationDelay: '0.3s' }} />
              </span>
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="flex justify-center animate-pop-in">
            <div className="bg-pink/20 text-pink-muted rounded-2xl px-4 py-2.5 text-sm font-medium border border-pink/30">
              {error}
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      <div className="relative px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-5 sm:py-3 bg-surface/80 backdrop-blur-xl border-t border-border">
        {/* Slash command autocomplete */}
        {slashFiltered.length > 0 && (
          <div className="absolute bottom-full start-3 end-3 sm:start-5 sm:end-5 mb-1 max-w-3xl mx-auto">
            <div className="bg-surface border border-border rounded-xl shadow-lg overflow-hidden">
              {slashFiltered.map((cmd, i) => (
                <button
                  key={cmd.name}
                  onMouseDown={(e) => { e.preventDefault(); acceptSlashCommand(cmd); }}
                  className={`w-full text-start px-3 py-2 text-sm flex items-baseline gap-2 transition-colors ${
                    i === slashIndex ? 'bg-accent/10 text-text' : 'text-muted hover:bg-accent/5'
                  }`}
                >
                  <span className="font-mono font-medium text-text">/{cmd.name}</span>
                  {cmd.args && <span className="text-muted/60 text-xs">{cmd.args}</span>}
                  <span className="text-muted/50 text-xs ms-auto">{cmd.description}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex items-end gap-2 max-w-3xl mx-auto">
          <div className="flex-1 flex items-end bg-surface border border-border rounded-2xl overflow-hidden">
            <textarea
              ref={textareaRef}
              dir="auto"
              value={input}
              onChange={(e) => { setInput(e.target.value); resizeTextarea(); }}
              onKeyDown={handleKeyDown}
              placeholder={t('chat.placeholder')}
              rows={1}
              disabled={loading}
              className="flex-1 resize-none bg-transparent px-4 py-3 text-sm text-text placeholder-muted/50 focus:outline-none disabled:opacity-50"
              style={{ maxHeight: '120px' }}
              onInput={resizeTextarea}
            />
            <button
              onClick={sendMessage}
              disabled={loading || !input.trim()}
              className="h-9 w-9 m-1.5 bg-accent hover:bg-accent-pressed active:scale-90 disabled:opacity-30 rounded-xl transition-all shrink-0 flex items-center justify-center"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
