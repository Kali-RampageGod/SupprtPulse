import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  Check,
  Copy,
  RotateCcw,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import type {
  Conversation,
  GuardrailConfig,
  KnowledgeArticle,
  TeamMember,
  Tenant,
  WidgetConfig,
} from '../types';
import { formatClockTime } from '../lib/format';

interface WidgetStudioViewProps {
  tenant: Tenant;
  widgetConfig: WidgetConfig;
  guardrails: GuardrailConfig;
  articles: KnowledgeArticle[];
  conversations: Conversation[];
  activeAgent: TeamMember | undefined;
  onSaveWidget: (patch: Partial<WidgetConfig>) => Promise<void>;
  onStartConversation: (payload: {
    customerName: string;
    customerEmail: string;
    customerCompany: string;
    message: string;
  }) => Promise<Conversation>;
  onSendMessage: (
    conversationId: string,
    payload: {
      sender: 'customer' | 'agent';
      senderName?: string;
      senderAvatar?: string;
      content: string;
    }
  ) => Promise<void>;
  onOpenInInbox: (conversationId: string) => void;
}

const SWATCHES = ['#2563EB', '#0F766E', '#18181B', '#4F46E5', '#B45309', '#BE123C'];

export function WidgetStudioView({
  tenant,
  widgetConfig,
  guardrails,
  articles,
  conversations,
  activeAgent,
  onSaveWidget,
  onStartConversation,
  onSendMessage,
  onOpenInInbox,
}: WidgetStudioViewProps) {
  const [form, setForm] = useState<WidgetConfig>(widgetConfig);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  // Live Visitor Simulator state
  const [visitorName, setVisitorName] = useState('Jordan Rivera');
  const [visitorEmail, setVisitorEmail] = useState('jordan@northstar.dev');
  const [visitorCompany, setVisitorCompany] = useState('Northstar Systems');
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [visitorInput, setVisitorInput] = useState('');
  const [sendingVisitor, setSendingVisitor] = useState(false);
  const [humanReplyInput, setHumanReplyInput] = useState('');
  const [sendingHuman, setSendingHuman] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setForm(widgetConfig);
    setActiveConvId(null);
    setSimError(null);
  }, [widgetConfig, tenant.id]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConvId) ?? null,
    [conversations, activeConvId]
  );

  const articleMap = useMemo(() => {
    const map = new Map<string, KnowledgeArticle>();
    for (const a of articles) map.set(a.id, a);
    return map;
  }, [articles]);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.messages.length]);

  const embedSnippet = `<script
  src="https://cdn.supportpulse.dev/widget.js"
  data-tenant="${tenant.slug}"
  data-public-key="${tenant.publicKey}"
  data-color="${form.brandColor}"
  data-position="${form.position}"
  async
></script>`;

  async function handleSave() {
    setSaving(true);
    try {
      await onSaveWidget(form);
      setSaved(true);
      setTimeout(() => setSaved(false), 2200);
    } finally {
      setSaving(false);
    }
  }

  function handleCopyEmbed() {
    void navigator.clipboard.writeText(embedSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleVisitorSend(textOverride?: string) {
    const text = (textOverride ?? visitorInput).trim();
    if (!text || sendingVisitor) return;
    setSendingVisitor(true);
    setSimError(null);
    setVisitorInput('');
    try {
      if (!activeConvId) {
        const created = await onStartConversation({
          customerName: visitorName.trim() || 'Website Visitor',
          customerEmail: visitorEmail.trim() || 'visitor@company.com',
          customerCompany: visitorCompany.trim() || 'Demo Visitor',
          message: text,
        });
        setActiveConvId(created.id);
      } else {
        await onSendMessage(activeConvId, {
          sender: 'customer',
          senderName: visitorName.trim() || 'Website Visitor',
          content: text,
        });
      }
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Message failed.');
    } finally {
      setSendingVisitor(false);
    }
  }

  async function handleInlineHumanReply() {
    if (!activeConvId || !humanReplyInput.trim() || sendingHuman) return;
    setSendingHuman(true);
    setSimError(null);
    try {
      await onSendMessage(activeConvId, {
        sender: 'agent',
        senderName: activeAgent?.name ?? 'Human Specialist',
        senderAvatar: activeAgent?.avatarUrl,
        content: humanReplyInput.trim(),
      });
      setHumanReplyInput('');
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'Human reply failed.');
    } finally {
      setSendingHuman(false);
    }
  }

  return (
    <div className="h-full flex flex-col lg:flex-row min-h-0 overflow-hidden bg-white dark:bg-zinc-950">
      {/* Left: Widget Branding & Embed Config */}
      <div className="w-full lg:w-[440px] shrink-0 h-full overflow-y-auto border-r border-zinc-200 dark:border-zinc-800 px-6 py-6 space-y-6">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="text-lg font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Widget Studio
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Customize &amp; test the embeddable widget for {tenant.name}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            {saved ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Saved
              </>
            ) : saving ? (
              'Saving...'
            ) : (
              'Save Widget'
            )}
          </button>
        </div>

        {/* Brand Color */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Accent Color
          </label>
          <div className="flex items-center gap-2">
            {SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setForm({ ...form, brandColor: hex })}
                aria-label={`Select color ${hex}`}
                className={`h-7 w-7 rounded-full border-2 transition-transform ${
                  form.brandColor === hex
                    ? 'border-zinc-900 dark:border-white scale-105'
                    : 'border-transparent'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
            <input
              type="text"
              value={form.brandColor}
              onChange={(e) => setForm({ ...form, brandColor: e.target.value })}
              className="w-24 px-2.5 py-1 text-xs font-mono rounded-md bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
            />
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Greeting Headline
            </label>
            <input
              type="text"
              value={form.greetingTitle}
              onChange={(e) => setForm({ ...form, greetingTitle: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
              Greeting Subtitle
            </label>
            <textarea
              rows={2}
              value={form.greetingSubtitle}
              onChange={(e) => setForm({ ...form, greetingSubtitle: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.showAiDisclosure}
                onChange={(e) => setForm({ ...form, showAiDisclosure: e.target.checked })}
                className="rounded accent-blue-600"
              />
              Show AI grounding disclosure in widget header
            </label>
            <label className="flex items-center gap-2.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.showCitationsToCustomer}
                onChange={(e) => setForm({ ...form, showCitationsToCustomer: e.target.checked })}
                className="rounded accent-blue-600"
              />
              Display cited Knowledge Base articles to visitors
            </label>
          </div>
        </div>

        {/* Simulated Visitor Identity */}
        <div className="pt-5 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
          <div className="text-xs font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Simulated Visitor Identity
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Name</label>
              <input
                type="text"
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">Company</label>
              <input
                type="text"
                value={visitorCompany}
                onChange={(e) => setVisitorCompany(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-zinc-500 mb-1">Email</label>
            <input
              type="email"
              value={visitorEmail}
              onChange={(e) => setVisitorEmail(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
            />
          </div>
        </div>

        {/* Embed Snippet */}
        <div className="pt-5 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Tenant Embed Script
            </span>
            <button
              type="button"
              onClick={handleCopyEmbed}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy snippet'}
            </button>
          </div>
          <pre className="p-3 rounded-lg bg-zinc-900 text-zinc-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
            {embedSnippet}
          </pre>
        </div>
      </div>

      {/* Right: Live Interactive Widget + Real-Time Handoff Sandbox */}
      <div className="flex-1 min-w-0 h-full overflow-y-auto bg-zinc-50 dark:bg-zinc-900/40 p-6 lg:p-8 flex flex-col items-center">
        <div className="w-full max-w-2xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
                Live Interactive Simulator
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Chats here create real conversations in {tenant.name}&apos;s Inbox and trigger live
                Gemini guardrails.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {activeConversation && (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenInInbox(activeConversation.id)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1 whitespace-nowrap"
                  >
                    Open in Inbox
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConvId(null);
                      setSimError(null);
                    }}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 flex items-center gap-1 whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    New Session
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Realistic Customer Widget Frame */}
          <div className="rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-sm flex flex-col h-[520px]">
            {/* Widget Header */}
            <div
              className="px-5 py-4 text-white flex items-center justify-between gap-3"
              style={{ backgroundColor: form.brandColor }}
            >
              <div>
                <div className="text-sm font-display font-semibold">{form.greetingTitle}</div>
                <div className="text-xs text-white/85 mt-0.5">
                  {form.showAiDisclosure
                    ? `${guardrails.agentName} · Grounded in ${tenant.name} Docs`
                    : `${tenant.name} Support`}
                </div>
              </div>
              <div className="text-[11px] font-mono text-white/80">
                {activeConversation
                  ? activeConversation.status === 'needs_human' ||
                    activeConversation.status === 'human_handling'
                    ? 'Human Specialist'
                    : 'AI Active'
                  : 'Ready'}
              </div>
            </div>

            {/* Widget Messages */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {!activeConversation ? (
                <div className="space-y-4">
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
                    {form.greetingSubtitle}
                  </p>
                  <div className="space-y-2">
                    <div className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                      Try asking a question
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {form.suggestedPrompts.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          disabled={sendingVisitor}
                          onClick={() => void handleVisitorSend(prompt)}
                          className="text-left px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-800 dark:text-zinc-200 hover:border-blue-600 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                activeConversation.messages
                  .filter((m) => m.sender !== 'internal_note')
                  .map((m) => {
                    if (m.sender === 'system') {
                      return (
                        <div
                          key={m.id}
                          className="text-center text-[11px] text-zinc-500 dark:text-zinc-400 py-1"
                        >
                          {m.content}
                        </div>
                      );
                    }
                    const isCustomer = m.sender === 'customer';
                    return (
                      <div
                        key={m.id}
                        className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}
                      >
                        <div className="text-[11px] text-zinc-400 mb-1 flex items-center gap-1.5">
                          <span>{m.senderName}</span>
                          {m.sender === 'ai' && typeof m.confidence === 'number' && (
                            <span className="font-mono tabular-nums">· {m.confidence}%</span>
                          )}
                          <span className="font-mono tabular-nums">
                            · {formatClockTime(m.timestamp)}
                          </span>
                        </div>
                        <div
                          className={`max-w-[84%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                            isCustomer
                              ? 'text-white'
                              : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200/70 dark:border-zinc-800'
                          }`}
                          style={isCustomer ? { backgroundColor: form.brandColor } : undefined}
                        >
                          {m.content}
                        </div>
                        {form.showCitationsToCustomer &&
                          m.sender === 'ai' &&
                          m.citedArticleIds &&
                          m.citedArticleIds.length > 0 && (
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                              <BookOpen className="w-3 h-3" />
                              {m.citedArticleIds.map((id) => {
                                const doc = articleMap.get(id);
                                return doc ? (
                                  <span key={id} className="underline underline-offset-2">
                                    {doc.title}
                                  </span>
                                ) : null;
                              })}
                            </div>
                          )}
                      </div>
                    );
                  })
              )}

              {sendingVisitor && (
                <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <Bot className="w-3.5 h-3.5 animate-pulse text-blue-600" />
                  <span>{guardrails.agentName} is checking {tenant.name} Knowledge Base...</span>
                </div>
              )}

              {simError && (
                <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2">
                  {simError}
                </div>
              )}

              <div ref={scrollRef} />
            </div>

            {/* Widget Input */}
            <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-2">
              <input
                type="text"
                value={visitorInput}
                onChange={(e) => setVisitorInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleVisitorSend();
                  }
                }}
                placeholder={form.placeholder}
                className="flex-1 px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                disabled={!visitorInput.trim() || sendingVisitor}
                onClick={() => void handleVisitorSend()}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-white disabled:opacity-50 transition-opacity flex items-center gap-1.5"
                style={{ backgroundColor: form.brandColor }}
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </div>
          </div>

          {/* Real-Time Split Handoff Responder when escalated */}
          {activeConversation &&
            (activeConversation.status === 'needs_human' ||
              activeConversation.status === 'human_handling') && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-zinc-950 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-medium text-amber-800 dark:text-amber-300">
                    {activeConversation.status === 'needs_human' ? (
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                    ) : (
                      <UserCheck className="w-4 h-4 shrink-0 text-emerald-600" />
                    )}
                    <span>
                      Live Human Handoff Desk ({activeAgent?.name ?? 'Support Specialist'})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenInInbox(activeConversation.id)}
                    className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                  >
                    Manage in Full Inbox
                  </button>
                </div>

                {activeConversation.escalationReason && (
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    Trigger: {activeConversation.escalationReason}
                  </p>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={humanReplyInput}
                    onChange={(e) => setHumanReplyInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleInlineHumanReply();
                      }
                    }}
                    placeholder={`Reply right now as ${activeAgent?.name ?? 'Human Agent'} and watch it arrive in the widget above...`}
                    className="flex-1 px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    disabled={!humanReplyInput.trim() || sendingHuman}
                    onClick={() => void handleInlineHumanReply()}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-50 whitespace-nowrap"
                  >
                    {sendingHuman ? 'Sending...' : 'Reply as Human'}
                  </button>
                </div>
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
