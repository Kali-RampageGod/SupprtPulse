import { useEffect, useMemo, useState } from 'react';
import { Menu, MessageSquareCode, X } from 'lucide-react';
import type {
  AuthUser,
  ConversationPriority,
  ConversationStatus,
  GuardrailConfig,
  KnowledgeArticle,
  MemberAvailability,
  MemberRole,
  TenantScopedWorkspace,
  WidgetConfig,
} from './types';
import { api, setAuthToken, subscribeTenantEvents } from './lib/api';
import { AuthGate } from './components/AuthGate';
import { Sidebar, type NavSection } from './components/Sidebar';
import { InboxView } from './components/InboxView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { GuardrailsView } from './components/GuardrailsView';
import { WidgetStudioView } from './components/WidgetStudioView';
import { AnalyticsView } from './components/AnalyticsView';
import { EvalSuiteView } from './components/EvalSuiteView';
import { TeamAccessView } from './components/TeamAccessView';

const SECTION_LABELS: Record<NavSection, string> = {
  inbox: 'Support Inbox',
  knowledge: 'Knowledge Base',
  guardrails: 'AI Guardrails',
  widget: 'Widget Studio',
  analytics: 'Analytics',
  evals: 'Eval Suite',
  team: 'Team & Access',
};

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [workspace, setWorkspace] = useState<TenantScopedWorkspace | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('inbox');
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [deniedMessage, setDeniedMessage] = useState<string | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    const showDenied = (event: Event) => {
      setDeniedMessage((event as CustomEvent<string>).detail);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setDeniedMessage(null), 5000);
    };
    window.addEventListener('permission-denied', showDenied);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('permission-denied', showDenied);
    };
  }, []);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('supportpulse-theme') === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    window.localStorage.setItem('supportpulse-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  // Authenticated tenant-scoped real-time SSE stream
  useEffect(() => {
    if (!authUser || !workspace) return;
    const unsubscribe = subscribeTenantEvents(authUser.tenantId, {
      onWorkspaceUpdate: (freshWorkspace) => {
        setWorkspace(freshWorkspace);
      },
      onConnectionChange: (connected) => {
        setSseConnected(connected);
      },
    });
    return unsubscribe;
  }, [authUser?.tenantId]);

  const conversations = workspace?.conversations ?? [];

  useEffect(() => {
    if (conversations.length > 0) {
      const stillExists = conversations.some((c) => c.id === selectedConversationId);
      if (!stillExists) {
        setSelectedConversationId(conversations[0].id);
      }
    } else {
      setSelectedConversationId(null);
    }
  }, [conversations, selectedConversationId]);

  const activeAgent = useMemo(() => {
    if (!workspace || !authUser) return undefined;
    return (
      workspace.teamMembers.find((m) => m.id === authUser.memberId) ??
      workspace.teamMembers[0]
    );
  }, [workspace, authUser]);

  const needsHumanCount = useMemo(
    () => conversations.filter((c) => c.status === 'needs_human').length,
    [conversations]
  );

  const openCount = useMemo(
    () => conversations.filter((c) => c.status !== 'resolved').length,
    [conversations]
  );

  function handleSignOut() {
    setAuthToken(null);
    setAuthUser(null);
    setWorkspace(null);
    setSelectedConversationId(null);
    setSseConnected(false);
    setActiveSection('inbox');
  }

  if (!authUser || !workspace) {
    return (
      <AuthGate
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onAuthenticated={({ token, user, workspace: ws }) => {
          setAuthToken(token);
          setAuthUser(user);
          setWorkspace(ws);
          setSelectedConversationId(ws.conversations[0]?.id ?? null);
          setActiveSection('inbox');
        }}
      />
    );
  }

  const tenantId = workspace.tenant.id;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
      {/* Desktop Sidebar */}
      <div className="hidden md:block h-full">
        <Sidebar
          activeTenant={workspace.tenant}
          authUser={authUser}
          activeSection={activeSection}
          onSelectSection={setActiveSection}
          needsHumanCount={needsHumanCount}
          openCount={openCount}
          activeAgent={activeAgent}
          sseConnected={sseConnected}
          onSignOut={handleSignOut}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
        />
      </div>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="relative z-10 h-full">
            <Sidebar
              activeTenant={workspace.tenant}
              authUser={authUser}
              activeSection={activeSection}
              onSelectSection={(sec) => {
                setActiveSection(sec);
                setMobileNavOpen(false);
              }}
              needsHumanCount={needsHumanCount}
              openCount={openCount}
              activeAgent={activeAgent}
              sseConnected={sseConnected}
              onSignOut={() => {
                setMobileNavOpen(false);
                handleSignOut();
              }}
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
                {workspace.tenant.name}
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

        {deniedMessage && (
          <div
            role="alert"
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-[90vw] rounded-lg bg-red-600 px-4 py-3 text-sm font-medium text-white shadow-lg"
          >
            You cannot do this. {deniedMessage}
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-hidden">
          {activeSection === 'inbox' && (
            <InboxView
              conversations={workspace.conversations}
              selectedId={selectedConversationId}
              onSelectConversation={setSelectedConversationId}
              articles={workspace.knowledgeBase}
              guardrails={workspace.guardrails}
              teamMembers={workspace.teamMembers}
              macros={workspace.macros}
              activeAgent={activeAgent}
              onSendMessage={async (conversationId, payload) => {
                try {
                  const res = await api.sendMessage(tenantId, conversationId, payload);
                  setWorkspace(res.workspace);
                } catch (err) {
                  const maybePayload = (
                    err as Error & { payload?: { workspace?: TenantScopedWorkspace } }
                  ).payload;
                  if (maybePayload?.workspace) setWorkspace(maybePayload.workspace);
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
                setWorkspace(res.workspace);
              }}
              onGenerateCopilotDraft={async (conversationId, guidance) => {
                const res = await api.generateCopilotDraft(tenantId, conversationId, guidance);
                setWorkspace(res.workspace);
                return { draft: res.draft, suggestedNextStep: res.suggestedNextStep };
              }}
              onOpenWidgetStudio={() => setActiveSection('widget')}
            />
          )}

          {activeSection === 'knowledge' && (
            <KnowledgeBaseView
              articles={workspace.knowledgeBase}
              guardrails={workspace.guardrails}
              onCreateArticle={async (data) => {
                const res = await api.createArticle(tenantId, data);
                setWorkspace(res.workspace);
              }}
              onUpdateArticle={async (articleId, patch: Partial<KnowledgeArticle>) => {
                const res = await api.updateArticle(tenantId, articleId, patch);
                setWorkspace(res.workspace);
              }}
              onDeleteArticle={async (articleId) => {
                const res = await api.deleteArticle(tenantId, articleId);
                setWorkspace(res.workspace);
              }}
              onTestSandbox={async (query) => {
                const res = await api.testSandbox(tenantId, query);
                setWorkspace(res.workspace);
                return res.evaluation;
              }}
            />
          )}

          {activeSection === 'guardrails' && (
            <GuardrailsView
              guardrails={workspace.guardrails}
              onSave={async (patch: Partial<GuardrailConfig>) => {
                const res = await api.updateGuardrails(tenantId, patch);
                setWorkspace(res.workspace);
              }}
            />
          )}

          {activeSection === 'widget' && (
            <WidgetStudioView
              tenant={workspace.tenant}
              widgetConfig={workspace.widgetConfig}
              guardrails={workspace.guardrails}
              articles={workspace.knowledgeBase}
              conversations={workspace.conversations}
              activeAgent={activeAgent}
              onSaveWidget={async (patch: Partial<WidgetConfig>) => {
                const res = await api.updateWidget(tenantId, patch);
                setWorkspace(res.workspace);
              }}
              onStartConversation={async (payload) => {
                try {
                  const res = await api.createConversation(tenantId, payload);
                  setWorkspace(res.workspace);
                  return res.conversation;
                } catch (err) {
                  const maybePayload = (
                    err as Error & { payload?: { workspace?: TenantScopedWorkspace } }
                  ).payload;
                  if (maybePayload?.workspace) setWorkspace(maybePayload.workspace);
                  throw err;
                }
              }}
              onSendMessage={async (conversationId, payload) => {
                try {
                  const res = await api.sendMessage(tenantId, conversationId, payload);
                  setWorkspace(res.workspace);
                } catch (err) {
                  const maybePayload = (
                    err as Error & { payload?: { workspace?: TenantScopedWorkspace } }
                  ).payload;
                  if (maybePayload?.workspace) setWorkspace(maybePayload.workspace);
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
              tenant={workspace.tenant}
              conversations={workspace.conversations}
              articles={workspace.knowledgeBase}
              guardrails={workspace.guardrails}
              auditEvents={workspace.auditEvents}
            />
          )}

          {activeSection === 'evals' && (
            <EvalSuiteView
              tenant={workspace.tenant}
              onRunEval={async (mode) => {
                const res = await api.runEval(tenantId, mode);
                setWorkspace(res.workspace);
                return res.summary;
              }}
            />
          )}

          {activeSection === 'team' && (
            <TeamAccessView
              tenant={workspace.tenant}
              teamMembers={workspace.teamMembers}
              macros={workspace.macros}
              sseConnected={sseConnected}
              onInviteMember={async (body) => {
                const res = await api.inviteMember(tenantId, body);
                setWorkspace(res.workspace);
              }}
              onUpdateMember={async (
                memberId,
                patch: { role?: MemberRole; availability?: MemberAvailability }
              ) => {
                const res = await api.updateMember(tenantId, memberId, patch);
                setWorkspace(res.workspace);
              }}
              onRemoveMember={async (memberId) => {
                const res = await api.removeMember(tenantId, memberId);
                setWorkspace(res.workspace);
              }}
              onCreateMacro={async (body) => {
                const res = await api.createMacro(tenantId, body);
                setWorkspace(res.workspace);
              }}
              onDeleteMacro={async (macroId) => {
                const res = await api.deleteMacro(tenantId, macroId);
                setWorkspace(res.workspace);
              }}
              onProbeCrossTenant={async () => {
                const foreignId = tenantId === 'tnt_acme' ? 'tnt_nordicpay' : 'tnt_acme';
                const result = await api.probeCrossTenantAccess(foreignId);
                // Refresh workspace so the security_blocked audit entry appears immediately
                const refreshed = await api.getState();
                setWorkspace(refreshed.workspace);
                return result;
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
