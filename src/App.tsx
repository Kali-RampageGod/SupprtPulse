import { useCallback, useEffect, useMemo, useState } from 'react';
import { Menu, MessageSquareCode, X } from 'lucide-react';
import type {
  ConversationPriority,
  ConversationStatus,
  GuardrailConfig,
  KnowledgeArticle,
  MemberAvailability,
  MemberRole,
  TenantPlan,
  WidgetConfig,
  WorkspaceState,
} from './types';
import { api } from './lib/api';
import { Sidebar, type NavSection } from './components/Sidebar';
import { InboxView } from './components/InboxView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { GuardrailsView } from './components/GuardrailsView';
import { WidgetStudioView } from './components/WidgetStudioView';
import { AnalyticsView } from './components/AnalyticsView';
import { TeamAccessView } from './components/TeamAccessView';
import { NewTenantModal } from './components/NewTenantModal';

const SECTION_LABELS: Record<NavSection, string> = {
  inbox: 'Support Inbox',
  knowledge: 'Knowledge Base',
  guardrails: 'AI Guardrails',
  widget: 'Widget Studio',
  analytics: 'Analytics',
  team: 'Team & Access',
};

export default function App() {
  const [state, setState] = useState<WorkspaceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [activeTenantId, setActiveTenantId] = useState<string>('');
  const [activeSection, setActiveSection] = useState<NavSection>('inbox');
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [activeAgentId, setActiveAgentId] = useState<string>('');
  const [newTenantOpen, setNewTenantOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('supportpulse-theme') === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    window.localStorage.setItem('supportpulse-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const fetchWorkspace = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.getState();
      setState(data);
      setActiveTenantId((prev) =>
        data.tenants.some((t) => t.id === prev) ? prev : data.tenants[0]?.id ?? ''
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load SupportPulse workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchWorkspace();
  }, [fetchWorkspace]);

  const activeTenant = useMemo(
    () => state?.tenants.find((t) => t.id === activeTenantId) ?? state?.tenants[0],
    [state, activeTenantId]
  );

  const tenantTeam = useMemo(
    () => (state && activeTenant ? state.teamMembers.filter((m) => m.tenantId === activeTenant.id) : []),
    [state, activeTenant]
  );

  const activeAgent = useMemo(
    () => tenantTeam.find((m) => m.id === activeAgentId) ?? tenantTeam[0],
    [tenantTeam, activeAgentId]
  );

  const tenantConversations = useMemo(
    () =>
      state && activeTenant
        ? state.conversations.filter((c) => c.tenantId === activeTenant.id)
        : [],
    [state, activeTenant]
  );

  const tenantArticles = useMemo(
    () =>
      state && activeTenant
        ? state.knowledgeBase.filter((k) => k.tenantId === activeTenant.id)
        : [],
    [state, activeTenant]
  );

  const tenantMacros = useMemo(
    () => (state && activeTenant ? state.macros.filter((m) => m.tenantId === activeTenant.id) : []),
    [state, activeTenant]
  );

  const tenantAuditEvents = useMemo(
    () =>
      state && activeTenant
        ? state.auditEvents.filter((e) => e.tenantId === activeTenant.id)
        : [],
    [state, activeTenant]
  );

  const tenantGuardrails = activeTenant && state ? state.guardrails[activeTenant.id] : undefined;
  const tenantWidget = activeTenant && state ? state.widgetConfigs[activeTenant.id] : undefined;

  useEffect(() => {
    if (tenantConversations.length > 0) {
      const stillExists = tenantConversations.some((c) => c.id === selectedConversationId);
      if (!stillExists) {
        setSelectedConversationId(tenantConversations[0].id);
      }
    } else {
      setSelectedConversationId(null);
    }
  }, [tenantConversations, selectedConversationId]);

  const needsHumanCount = useMemo(
    () => tenantConversations.filter((c) => c.status === 'needs_human').length,
    [tenantConversations]
  );

  const openCount = useMemo(
    () => tenantConversations.filter((c) => c.status !== 'resolved').length,
    [tenantConversations]
  );

  if (loading && !state) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-white dark:bg-zinc-950">
        <div className="space-y-2 text-center">
          <div className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Loading SupportPulse
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            Syncing multi-tenant workspaces and knowledge base...
          </div>
        </div>
      </div>
    );
  }

  if (loadError || !state || !activeTenant || !tenantGuardrails || !tenantWidget) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-white dark:bg-zinc-950 p-6">
        <div className="max-w-sm w-full rounded-xl border border-zinc-200 dark:border-zinc-800 p-6 text-center space-y-3">
          <h1 className="text-base font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Workspace Unavailable
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {loadError ?? 'Unable to initialize tenant data.'}
          </p>
          <button
            type="button"
            onClick={() => void fetchWorkspace()}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  const tenantId = activeTenant.id;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      {/* Desktop Sidebar */}
      <div className="hidden md:block h-full">
        <Sidebar
          tenants={state.tenants}
          activeTenant={activeTenant}
          onSelectTenant={(id) => {
            setActiveTenantId(id);
            setSelectedConversationId(null);
          }}
          onOpenNewTenant={() => setNewTenantOpen(true)}
          activeSection={activeSection}
          onSelectSection={(sec) => setActiveSection(sec)}
          needsHumanCount={needsHumanCount}
          openCount={openCount}
          activeAgent={activeAgent}
          teamMembers={tenantTeam}
          onSwitchActiveAgent={setActiveAgentId}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
        />
      </div>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="relative z-10 h-full">
            <Sidebar
              tenants={state.tenants}
              activeTenant={activeTenant}
              onSelectTenant={(id) => {
                setActiveTenantId(id);
                setSelectedConversationId(null);
                setMobileNavOpen(false);
              }}
              onOpenNewTenant={() => {
                setMobileNavOpen(false);
                setNewTenantOpen(true);
              }}
              activeSection={activeSection}
              onSelectSection={(sec) => {
                setActiveSection(sec);
                setMobileNavOpen(false);
              }}
              needsHumanCount={needsHumanCount}
              openCount={openCount}
              activeAgent={activeAgent}
              teamMembers={tenantTeam}
              onSwitchActiveAgent={setActiveAgentId}
              darkMode={darkMode}
              onToggleDarkMode={() => setDarkMode((d) => !d)}
            />
          </div>
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
            className="flex-1 bg-zinc-950/40 flex items-start justify-end p-4"
          >
            <X className="w-5 h-5 text-white" />
          </button>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 h-full flex flex-col">
        {/* Contextual Top Bar */}
        <header className="h-13 shrink-0 px-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4 bg-white dark:bg-zinc-950">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="md:hidden h-8 w-8 rounded-md flex items-center justify-center text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 text-xs min-w-0 truncate">
              <span className="text-zinc-500 dark:text-zinc-400 truncate">
                {activeTenant.name}
              </span>
              <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {SECTION_LABELS[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeSection !== 'widget' ? (
              <button
                type="button"
                onClick={() => setActiveSection('widget')}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <MessageSquareCode className="w-3.5 h-3.5" />
                Live Widget Simulator
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveSection('inbox')}
                className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                Return to Inbox
              </button>
            )}
          </div>
        </header>

        {/* Active Viewport */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeSection === 'inbox' && (
            <InboxView
              conversations={tenantConversations}
              selectedId={selectedConversationId}
              onSelectConversation={setSelectedConversationId}
              articles={tenantArticles}
              guardrails={tenantGuardrails}
              teamMembers={tenantTeam}
              macros={tenantMacros}
              activeAgent={activeAgent}
              onSendMessage={async (conversationId, payload) => {
                try {
                  const res = await api.sendMessage(tenantId, conversationId, payload);
                  setState(res.state);
                } catch (err) {
                  const maybePayload = (err as Error & { payload?: { state?: WorkspaceState } })
                    .payload;
                  if (maybePayload?.state) setState(maybePayload.state);
                  throw err;
                }
              }}
              onUpdateConversation={async (
                conversationId,
                patch: {
                  status?: ConversationStatus;
                  priority?: ConversationPriority;
                  assigneeId?: string | null;
                  unreadCount?: number;
                  actorName?: string;
                }
              ) => {
                const res = await api.updateConversation(tenantId, conversationId, patch);
                setState(res.state);
              }}
              onGenerateCopilotDraft={async (conversationId, guidance) => {
                const res = await api.generateCopilotDraft(tenantId, conversationId, guidance);
                setState(res.state);
                return { draft: res.draft, suggestedNextStep: res.suggestedNextStep };
              }}
              onOpenWidgetStudio={() => setActiveSection('widget')}
            />
          )}

          {activeSection === 'knowledge' && (
            <KnowledgeBaseView
              articles={tenantArticles}
              guardrails={tenantGuardrails}
              onCreateArticle={async (data) => {
                const res = await api.createArticle(tenantId, data);
                setState(res.state);
              }}
              onUpdateArticle={async (articleId, patch: Partial<KnowledgeArticle>) => {
                const res = await api.updateArticle(tenantId, articleId, patch);
                setState(res.state);
              }}
              onDeleteArticle={async (articleId) => {
                const res = await api.deleteArticle(tenantId, articleId);
                setState(res.state);
              }}
              onTestSandbox={async (query) => {
                const res = await api.testSandbox(tenantId, query);
                setState(res.state);
                return res.evaluation;
              }}
            />
          )}

          {activeSection === 'guardrails' && (
            <GuardrailsView
              guardrails={tenantGuardrails}
              onSave={async (patch: Partial<GuardrailConfig>) => {
                const res = await api.updateGuardrails(tenantId, patch);
                setState(res.state);
              }}
            />
          )}

          {activeSection === 'widget' && (
            <WidgetStudioView
              tenant={activeTenant}
              widgetConfig={tenantWidget}
              guardrails={tenantGuardrails}
              articles={tenantArticles}
              conversations={tenantConversations}
              activeAgent={activeAgent}
              onSaveWidget={async (patch: Partial<WidgetConfig>) => {
                const res = await api.updateWidget(tenantId, patch);
                setState(res.state);
              }}
              onStartConversation={async (payload) => {
                try {
                  const res = await api.createConversation(tenantId, payload);
                  setState(res.state);
                  return res.conversation;
                } catch (err) {
                  const maybePayload = (
                    err as Error & { payload?: { state?: WorkspaceState; conversation?: unknown } }
                  ).payload;
                  if (maybePayload?.state) setState(maybePayload.state);
                  throw err;
                }
              }}
              onSendMessage={async (conversationId, payload) => {
                try {
                  const res = await api.sendMessage(tenantId, conversationId, payload);
                  setState(res.state);
                } catch (err) {
                  const maybePayload = (err as Error & { payload?: { state?: WorkspaceState } })
                    .payload;
                  if (maybePayload?.state) setState(maybePayload.state);
                  throw err;
                }
              }}
              onOpenInInbox={(convId) => {
                setSelectedConversationId(convId);
                setActiveSection('inbox');
              }}
            />
          )}

          {activeSection === 'analytics' && (
            <AnalyticsView
              tenant={activeTenant}
              conversations={tenantConversations}
              articles={tenantArticles}
              guardrails={tenantGuardrails}
              auditEvents={tenantAuditEvents}
            />
          )}

          {activeSection === 'team' && (
            <TeamAccessView
              tenant={activeTenant}
              teamMembers={tenantTeam}
              macros={tenantMacros}
              onInviteMember={async (body: { name: string; email: string; role: MemberRole }) => {
                const res = await api.inviteMember(tenantId, body);
                setState(res.state);
              }}
              onUpdateMember={async (
                memberId,
                patch: { role?: MemberRole; availability?: MemberAvailability }
              ) => {
                const res = await api.updateMember(tenantId, memberId, patch);
                setState(res.state);
              }}
              onRemoveMember={async (memberId) => {
                const res = await api.removeMember(tenantId, memberId);
                setState(res.state);
              }}
              onCreateMacro={async (body) => {
                const res = await api.createMacro(tenantId, body);
                setState(res.state);
              }}
              onDeleteMacro={async (macroId) => {
                const res = await api.deleteMacro(tenantId, macroId);
                setState(res.state);
              }}
              onResetWorkspace={async () => {
                const fresh = await api.resetWorkspace();
                setState(fresh);
                setActiveTenantId(fresh.tenants[0]?.id ?? '');
                setSelectedConversationId(null);
              }}
            />
          )}
        </main>
      </div>

      <NewTenantModal
        open={newTenantOpen}
        onClose={() => setNewTenantOpen(false)}
        onCreate={async (data: {
          name: string;
          domain: string;
          industry: string;
          plan: TenantPlan;
        }) => {
          const res = await api.createTenant(data);
          setState(res.state);
          setActiveTenantId(res.tenant.id);
          setActiveSection('knowledge');
        }}
      />
    </div>
  );
}
