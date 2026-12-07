import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  CornerDownLeft,
  FileText,
  Lock,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type {
  Conversation,
  ConversationPriority,
  ConversationStatus,
  GuardrailConfig,
  KnowledgeArticle,
  Macro,
  TeamMember,
} from '../types';
import {
  formatClockTime,
  formatRelativeTime,
  priorityColorClass,
  priorityLabel,
  sentimentLabel,
  statusColorClass,
  statusLabel,
} from '../lib/format';
import { Avatar } from './Avatar';

interface InboxViewProps {
  conversations: Conversation[];
  selectedId: string | null;
  onSelectConversation: (id: string) => void;
  articles: KnowledgeArticle[];
  guardrails: GuardrailConfig;
  teamMembers: TeamMember[];
  macros: Macro[];
  activeAgent: TeamMember | undefined;
  onSendMessage: (
    conversationId: string,
    payload: {
      sender: 'customer' | 'agent' | 'internal_note';
      senderName?: string;
      senderAvatar?: string;
      content: string;
    }
  ) => Promise<void>;
  onUpdateConversation: (
    conversationId: string,
    patch: {
      status?: ConversationStatus;
      priority?: ConversationPriority;
      assigneeId?: string | null;
      unreadCount?: number;
      actorName?: string;
    }
  ) => Promise<void>;
  onGenerateCopilotDraft: (
    conversationId: string,
    guidance?: string
  ) => Promise<{ draft: string; suggestedNextStep: string }>;
  onOpenWidgetStudio: () => void;
}

type QueueFilter = 'all' | 'needs_human' | 'ai_handling' | 'resolved';
type ComposerMode = 'agent' | 'internal_note' | 'customer';

export function InboxView({
  conversations,
  selectedId,
  onSelectConversation,
  articles,
  guardrails,
  teamMembers,
  macros,
  activeAgent,
  onSendMessage,
  onUpdateConversation,
  onGenerateCopilotDraft,
  onOpenWidgetStudio,
}: InboxViewProps) {
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [search, setSearch] = useState('');
  const [composerMode, setComposerMode] = useState<ComposerMode>('agent');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [draftingCopilot, setDraftingCopilot] = useState(false);
  const [copilotHint, setCopilotHint] = useState<string | null>(null);
  const [macrosOpen, setMacrosOpen] = useState(false);
  const [expandedArticleId, setExpandedArticleId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const articleMap = useMemo(() => {
    const map = new Map<string, KnowledgeArticle>();
    for (const a of articles) map.set(a.id, a);
    return map;
  }, [articles]);

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations
      .filter((c) => {
        if (filter === 'needs_human') {
          return c.status === 'needs_human' || c.status === 'human_handling';
        }
        if (filter === 'ai_handling') return c.status === 'ai_handling';
        if (filter === 'resolved') return c.status === 'resolved';
        return true;
      })
      .filter((c) => {
        if (!q) return true;
        return (
          c.subject.toLowerCase().includes(q) ||
          c.customer.name.toLowerCase().includes(q) ||
          c.customer.company.toLowerCase().includes(q) ||
          c.messages.some((m) => m.content.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [conversations, filter, search]);

  const selected = useMemo(
    () =>
      conversations.find((c) => c.id === selectedId) ??
      filteredConversations[0] ??
      null,
    [conversations, selectedId, filteredConversations]
  );

  useEffect(() => {
    setCopilotHint(null);
    setErrorBanner(null);
    setExpandedArticleId(null);
  }, [selected?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selected?.messages.length]);

  const counts = useMemo(() => {
    return {
      all: conversations.length,
      needs_human: conversations.filter(
        (c) => c.status === 'needs_human' || c.status === 'human_handling'
      ).length,
      ai_handling: conversations.filter((c) => c.status === 'ai_handling').length,
      resolved: conversations.filter((c) => c.status === 'resolved').length,
    };
  }, [conversations]);

  async function handleSend() {
    if (!selected || !draft.trim() || sending) return;
    setSending(true);
    setErrorBanner(null);
    try {
      await onSendMessage(selected.id, {
        sender: composerMode,
        senderName:
          composerMode === 'customer'
            ? selected.customer.name
            : activeAgent?.name ?? 'Support Specialist',
        senderAvatar:
          composerMode === 'customer' ? selected.customer.avatarUrl : activeAgent?.avatarUrl,
        content: draft.trim(),
      });
      setDraft('');
      setCopilotHint(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  }

  async function handleCopilot() {
    if (!selected || draftingCopilot) return;
    setDraftingCopilot(true);
    setErrorBanner(null);
    try {
      const res = await onGenerateCopilotDraft(selected.id);
      setComposerMode('agent');
      setDraft(res.draft);
      setCopilotHint(res.suggestedNextStep);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'AI Copilot draft failed.');
    } finally {
      setDraftingCopilot(false);
    }
  }

  const expandedArticle = expandedArticleId ? articleMap.get(expandedArticleId) : null;

  return (
    <div className="h-full flex min-h-0 overflow-hidden bg-white dark:bg-zinc-950">
      {/* Pane 1: Conversation Queue */}
      <section className="w-[332px] shrink-0 h-full flex flex-col border-r border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
        <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search conversations or customers..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
            {(
              [
                { id: 'all', label: 'All', count: counts.all },
                { id: 'needs_human', label: 'Human', count: counts.needs_human },
                { id: 'ai_handling', label: 'AI', count: counts.ai_handling },
                { id: 'resolved', label: 'Done', count: counts.resolved },
              ] as Array<{ id: QueueFilter; label: string; count: number }>
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`py-1.5 px-1.5 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap flex items-center justify-center gap-1 ${
                    active
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono tabular-nums text-[10px] opacity-70">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-900">
          {filteredConversations.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                No matching conversations
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Try clearing filters or start a live test chat from the Widget Studio.
              </p>
              <button
                type="button"
                onClick={onOpenWidgetStudio}
                className="mt-4 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
              >
                Open Widget Simulator
              </button>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const isSelected = selected?.id === conv.id;
              const lastMsg = conv.messages[conv.messages.length - 1];
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => {
                    onSelectConversation(conv.id);
                    if (conv.unreadCount > 0) {
                      void onUpdateConversation(conv.id, { unreadCount: 0 });
                    }
                  }}
                  className={`w-full text-left px-4 py-3.5 transition-colors block ${
                    isSelected
                      ? 'bg-blue-50/70 dark:bg-blue-950/30'
                      : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/60'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <Avatar
                      name={conv.customer.name}
                      src={conv.customer.avatarUrl}
                      size="sm"
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {conv.customer.name}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500 shrink-0">
                          {formatRelativeTime(conv.updatedAt)}
                        </span>
                      </div>

                      <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate mt-0.5">
                        {conv.subject}
                      </div>

                      <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {lastMsg?.content}
                      </p>

                      <div className="flex items-center justify-between gap-2 mt-2 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0 truncate">
                          <span className={`font-medium ${statusColorClass(conv.status)}`}>
                            {statusLabel(conv.status)}
                          </span>
                          <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                            ·
                          </span>
                          <span className={priorityColorClass(conv.priority)}>
                            {priorityLabel(conv.priority)}
                          </span>
                          {conv.aiConfidence !== null && (
                            <>
                              <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                                AI {conv.aiConfidence}%
                              </span>
                            </>
                          )}
                        </div>
                        {conv.unreadCount > 0 && (
                          <span className="font-mono tabular-nums text-[11px] font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                            {conv.unreadCount} new
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Pane 2: Active Thread */}
      {selected ? (
        <section className="flex-1 min-w-0 h-full flex flex-col bg-white dark:bg-zinc-950">
          {/* Thread Header */}
          <div className="px-6 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-[15px] font-display font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {selected.subject}
              </h2>
              <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                <span className="truncate">{selected.customer.company}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-medium ${statusColorClass(selected.status)}`}>
                  {statusLabel(selected.status)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">SLA {selected.slaTargetMinutes}m</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {selected.status === 'ai_handling' && (
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateConversation(selected.id, {
                      status: 'human_handling',
                      assigneeId: activeAgent?.id ?? selected.assigneeId,
                      actorName: activeAgent?.name,
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  Take Over
                </button>
              )}

              {(selected.status === 'needs_human' || selected.status === 'human_handling') && (
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateConversation(selected.id, {
                      status: 'ai_handling',
                      actorName: activeAgent?.name,
                    })
                  }
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Bot className="w-3.5 h-3.5" />
                  Return to AI
                </button>
              )}

              {selected.status !== 'resolved' ? (
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateConversation(selected.id, {
                      status: 'resolved',
                      actorName: activeAgent?.name,
                    })
                  }
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Resolve
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateConversation(selected.id, {
                      status: 'human_handling',
                      actorName: activeAgent?.name,
                    })
                  }
                  className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                >
                  Reopen Thread
                </button>
              )}
            </div>
          </div>

          {/* Escalation Notice Banner (clean hairline container, no thick left bar) */}
          {selected.status === 'needs_human' && selected.escalationReason && (
            <div className="px-6 py-2.5 bg-amber-50/70 dark:bg-amber-950/25 border-b border-amber-200/70 dark:border-amber-900/50 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 min-w-0">
                <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span className="font-medium shrink-0">Escalated by Guardrail:</span>
                <span className="truncate">{selected.escalationReason}</span>
              </div>
              <button
                type="button"
                onClick={handleCopilot}
                disabled={draftingCopilot}
                className="text-xs font-medium text-amber-900 dark:text-amber-200 underline underline-offset-2 hover:opacity-80 whitespace-nowrap shrink-0"
              >
                {draftingCopilot ? 'Drafting...' : 'Draft Human Reply'}
              </button>
            </div>
          )}

          {/* Message Timeline */}
          <div className="flex-1 overflow-y-auto px-6 py-6 space-y-5">
            {selected.messages.map((msg) => {
              if (msg.sender === 'system') {
                return (
                  <div key={msg.id} className="flex items-center gap-3 py-1">
                    <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 text-center max-w-lg">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        {msg.senderName}
                      </span>{' '}
                      · {msg.content} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatClockTime(msg.timestamp)}
                      </span>
                    </div>
                    <div className="flex-1 h-px bg-zinc-200 dark:bg-zinc-800" />
                  </div>
                );
              }

              if (msg.sender === 'internal_note') {
                return (
                  <div
                    key={msg.id}
                    className="rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/50 px-4 py-3"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5 text-xs">
                      <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 font-medium">
                        <Lock className="w-3.5 h-3.5" />
                        <span>{msg.senderName}</span>
                        <span className="text-amber-700/70 dark:text-amber-400/70 font-normal">
                          · Internal note (hidden from customer)
                        </span>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-amber-700/70 dark:text-amber-400/70">
                        {formatClockTime(msg.timestamp)}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed text-amber-950 dark:text-amber-100 whitespace-pre-wrap">
                      {msg.content}
                    </p>
                  </div>
                );
              }

              const isCustomer = msg.sender === 'customer';
              const isAi = msg.sender === 'ai';

              return (
                <div
                  key={msg.id}
                  className={`flex items-start gap-3 ${isCustomer ? '' : 'justify-end'}`}
                >
                  {isCustomer && (
                    <Avatar
                      name={msg.senderName}
                      src={msg.senderAvatar || selected.customer.avatarUrl}
                      size="sm"
                      className="mt-0.5"
                    />
                  )}

                  <div className={`max-w-[76%] ${isCustomer ? '' : 'items-end flex flex-col'}`}>
                    <div className="flex items-center gap-2 mb-1 text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="font-medium text-zinc-800 dark:text-zinc-200">
                        {msg.senderName}
                      </span>
                      {isAi && typeof msg.confidence === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                            {msg.confidence}% grounded
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatClockTime(msg.timestamp)}
                      </span>
                    </div>

                    <div
                      className={`rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                        isCustomer
                          ? 'bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200/70 dark:border-zinc-800'
                          : isAi
                            ? 'bg-blue-50/60 dark:bg-blue-950/30 text-zinc-900 dark:text-zinc-100 border border-blue-200/80 dark:border-blue-900/60'
                            : 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                      }`}
                    >
                      {msg.content}
                    </div>

                    {isAi && msg.citedArticleIds && msg.citedArticleIds.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <span className="flex items-center gap-1">
                          <BookOpen className="w-3 h-3" />
                          Sources:
                        </span>
                        {msg.citedArticleIds.map((docId) => {
                          const doc = articleMap.get(docId);
                          if (!doc) return null;
                          const isOpen = expandedArticleId === doc.id;
                          return (
                            <button
                              key={docId}
                              type="button"
                              onClick={() =>
                                setExpandedArticleId(isOpen ? null : doc.id)
                              }
                              className="text-blue-600 dark:text-blue-400 hover:underline underline-offset-2 font-medium"
                            >
                              {doc.title}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {!isCustomer && (
                    isAi ? (
                      <div className="h-8 w-8 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                        <Bot className="w-4 h-4" />
                      </div>
                    ) : (
                      <Avatar
                        name={msg.senderName}
                        src={msg.senderAvatar || activeAgent?.avatarUrl}
                        size="sm"
                        className="mt-0.5"
                      />
                    )
                  )}
                </div>
              );
            })}

            {expandedArticle && (
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-4">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Cited Knowledge Base Excerpt · {expandedArticle.title}
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedArticleId(null)}
                    className="text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                  >
                    Close
                  </button>
                </div>
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {expandedArticle.content}
                </p>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Composer */}
          <div className="px-6 py-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-950">
            {errorBanner && (
              <div className="mb-3 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2">
                {errorBanner}
              </div>
            )}

            {copilotHint && (
              <div className="mb-3 flex items-center justify-between gap-2 text-xs text-blue-800 dark:text-blue-300 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/70 dark:border-blue-900/50 rounded-lg px-3 py-2">
                <span>
                  <span className="font-medium">Copilot suggestion:</span> {copilotHint}
                </span>
                <button
                  type="button"
                  onClick={() => setCopilotHint(null)}
                  className="text-[11px] opacity-70 hover:opacity-100"
                >
                  Dismiss
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-900">
                {(
                  [
                    { id: 'agent', label: 'Reply' },
                    { id: 'internal_note', label: 'Internal Note' },
                    { id: 'customer', label: 'Simulate Customer' },
                  ] as Array<{ id: ComposerMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setComposerMode(mode.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      composerMode === mode.id
                        ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 relative">
                <button
                  type="button"
                  onClick={() => setMacrosOpen((v) => !v)}
                  className="px-2.5 py-1 text-xs font-medium rounded-md text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Macros
                </button>

                <button
                  type="button"
                  onClick={handleCopilot}
                  disabled={draftingCopilot}
                  className="px-2.5 py-1 text-xs font-medium rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {draftingCopilot ? 'Drafting...' : 'AI Copilot Draft'}
                </button>

                {macrosOpen && (
                  <div className="absolute right-0 bottom-9 z-30 w-72 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 shadow-lg py-1.5">
                    <div className="px-3 py-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                      Insert Saved Macro
                    </div>
                    {macros.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-zinc-500">No macros saved yet.</div>
                    ) : (
                      macros.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setComposerMode('agent');
                            setDraft((prev) => (prev ? `${prev}\n${m.body}` : m.body));
                            setMacrosOpen(false);
                          }}
                          className="w-full px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                              {m.title}
                            </span>
                            <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400 shrink-0">
                              {m.shortcut}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            {m.body}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>

            <div
              className={`rounded-xl border bg-white dark:bg-zinc-900 transition-colors ${
                composerMode === 'internal_note'
                  ? 'border-amber-300 dark:border-amber-800/70'
                  : 'border-zinc-200 dark:border-zinc-800 focus-within:border-blue-600'
              }`}
            >
              <textarea
                rows={3}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={
                  composerMode === 'internal_note'
                    ? 'Write a private note for your support team...'
                    : composerMode === 'customer'
                      ? `Type a follow-up as ${selected.customer.name} (if AI Handling is active, ${guardrails.agentName} will evaluate live)...`
                      : `Reply to ${selected.customer.name}...`
                }
                className="w-full px-3.5 py-2.5 text-sm bg-transparent text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 resize-none focus:outline-none"
              />
              <div className="px-3.5 py-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 flex items-center gap-1">
                  <CornerDownLeft className="w-3 h-3" />
                  Cmd/Ctrl + Enter to send
                </span>
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={!draft.trim() || sending}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap ${
                    composerMode === 'internal_note'
                      ? 'bg-amber-600 text-white hover:bg-amber-700'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  {sending
                    ? composerMode === 'customer'
                      ? 'Evaluating AI...'
                      : 'Sending...'
                    : composerMode === 'internal_note'
                      ? 'Add Note'
                      : composerMode === 'customer'
                        ? 'Send as Customer'
                        : 'Send Reply'}
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <div className="flex-1 flex items-center justify-center p-8 text-center">
          <div>
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              Select a conversation to inspect
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Or launch a fresh customer session in Widget Studio to test live AI routing.
            </p>
          </div>
        </div>
      )}

      {/* Pane 3: Customer & Guardrail Inspector */}
      {selected && (
        <aside className="hidden xl:flex w-[300px] shrink-0 h-full flex-col border-l border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-950 overflow-y-auto divide-y divide-zinc-200 dark:divide-zinc-800">
          {/* Customer Profile */}
          <div className="p-5">
            <div className="flex items-center gap-3 mb-4">
              <Avatar
                name={selected.customer.name}
                src={selected.customer.avatarUrl}
                size="md"
              />
              <div className="min-w-0">
                <div className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  {selected.customer.name}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {selected.customer.email}
                </div>
              </div>
            </div>

            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Company</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  {selected.customer.company}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Plan Tier</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                  {selected.customer.planTier}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Location</dt>
                <dd className="text-zinc-700 dark:text-zinc-300">{selected.customer.location}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Past Threads</dt>
                <dd className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                  {selected.customer.previousConversations}
                </dd>
              </div>
            </dl>
          </div>

          {/* Ticket Assignment & Priority */}
          <div className="p-5 space-y-3.5">
            <h3 className="text-xs font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Routing & Ownership
            </h3>

            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Assigned Specialist
              </label>
              <div className="relative">
                <select
                  value={selected.assigneeId ?? ''}
                  onChange={(e) =>
                    void onUpdateConversation(selected.id, {
                      assigneeId: e.target.value || null,
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                >
                  <option value="">Unassigned (AI Queue)</option>
                  {teamMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.role} · {m.availability})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Priority
              </label>
              <select
                value={selected.priority}
                onChange={(e) =>
                  void onUpdateConversation(selected.id, {
                    priority: e.target.value as ConversationPriority,
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              >
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
          </div>

          {/* Guardrail Evaluation Summary */}
          <div className="p-5 space-y-3.5">
            <h3 className="text-xs font-display font-semibold text-zinc-900 dark:text-zinc-100">
              AI Guardrail Evaluation
            </h3>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-zinc-500 dark:text-zinc-400">Grounding Confidence</span>
                <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                  {selected.aiConfidence !== null ? `${selected.aiConfidence}%` : '—'}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    selected.aiConfidence === null
                      ? 'bg-zinc-400'
                      : selected.aiConfidence >= guardrails.confidenceThreshold
                        ? 'bg-emerald-600'
                        : 'bg-amber-600'
                  }`}
                  style={{ width: `${selected.aiConfidence ?? 0}%` }}
                />
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 font-mono tabular-nums">
                Tenant threshold: {guardrails.confidenceThreshold}%
              </div>
            </div>

            <dl className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Sentiment</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                  {sentimentLabel(selected.sentiment)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Topics</dt>
                <dd className="text-zinc-700 dark:text-zinc-300 text-right truncate">
                  {selected.tags.join(' · ') || 'None'}
                </dd>
              </div>
            </dl>

            {selected.escalationReason && (
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400 mb-1">
                  Handoff Trigger
                </div>
                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {selected.escalationReason}
                </p>
              </div>
            )}

            {(() => {
              const lastAi = [...selected.messages].reverse().find((m) => m.sender === 'ai');
              const chunks = lastAi?.retrievedChunks ?? [];
              const pii = lastAi?.piiRedactions ?? [];
              if (chunks.length === 0 && pii.length === 0) return null;
              return (
                <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
                  {pii.length > 0 && (
                    <div className="text-[11px] text-blue-700 dark:text-blue-400">
                      PII Redacted before LLM:{' '}
                      <span className="font-mono">
                        {pii.map((r) => `${r.count} ${r.type}`).join(', ')}
                      </span>
                    </div>
                  )}
                  {chunks.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        Top Retrieved RAG Chunks
                      </div>
                      {chunks.slice(0, 3).map((ch) => (
                        <div
                          key={ch.chunkId}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="text-zinc-700 dark:text-zinc-300 truncate">
                            {ch.articleTitle}
                          </span>
                          <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400 shrink-0">
                            {ch.similarity.toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <button
              type="button"
              onClick={onOpenWidgetStudio}
              className="w-full mt-2 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors flex items-center justify-between"
            >
              <span className="flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5" />
                Test New Visitor Chat
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}
