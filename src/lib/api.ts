import type {
  AiEvaluationResult,
  AuthUser,
  Conversation,
  EvalRunSummary,
  GuardrailConfig,
  KnowledgeArticle,
  Macro,
  PublicWorkspaceSummary,
  TeamMember,
  Tenant,
  TenantScopedWorkspace,
  WidgetConfig,
} from '../types';

// Bearer session token is kept strictly in JS memory (never localStorage or sessionStorage)
let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) ?? {}),
  };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    const error = new Error(errMsg) as Error & { status?: number; payload?: unknown };
    error.status = res.status;
    error.payload = data;
    if (res.status === 403 && options?.method && options.method !== 'GET') {
      window.dispatchEvent(new CustomEvent('permission-denied', { detail: errMsg }));
    }
    throw error;
  }
  return data as T;
}

export const api = {
  // Public Auth Endpoints
  listWorkspaces: () => request<{ workspaces: PublicWorkspaceSummary[] }>('/api/auth/workspaces'),

  claimWorkspace: (body: {
    tenantId: string;
    email: string;
    password: string;
    name?: string;
  }) =>
    request<{ token: string; user: AuthUser; workspace: TenantScopedWorkspace }>(
      '/api/auth/claim',
      { method: 'POST', body: JSON.stringify(body) }
    ),

  registerWorkspace: (body: {
    organizationName: string;
    industry: string;
    plan: Tenant['plan'];
    name: string;
    email: string;
    password: string;
  }) =>
    request<{ token: string; user: AuthUser; workspace: TenantScopedWorkspace }>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify(body) }
    ),

  login: (body: { email: string; password: string }) =>
    request<{ token: string; user: AuthUser; workspace: TenantScopedWorkspace }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(body) }
    ),

  // Authenticated & Tenant-Isolated Endpoints
  getState: () =>
    request<{ user: AuthUser; workspace: TenantScopedWorkspace }>('/api/state'),

  createArticle: (
    tenantId: string,
    body: { title: string; category: string; content: string; sourceUrl?: string; active?: boolean }
  ) =>
    request<{ article: KnowledgeArticle; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/kb`,
      { method: 'POST', body: JSON.stringify(body) }
    ),

  updateArticle: (tenantId: string, articleId: string, patch: Partial<KnowledgeArticle>) =>
    request<{ article: KnowledgeArticle; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/kb/${articleId}`,
      { method: 'PUT', body: JSON.stringify(patch) }
    ),

  deleteArticle: (tenantId: string, articleId: string) =>
    request<{ workspace: TenantScopedWorkspace }>(`/api/tenants/${tenantId}/kb/${articleId}`, {
      method: 'DELETE',
    }),

  updateGuardrails: (tenantId: string, patch: Partial<GuardrailConfig>) =>
    request<{ guardrails: GuardrailConfig; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/guardrails`,
      { method: 'PUT', body: JSON.stringify(patch) }
    ),

  updateWidget: (tenantId: string, patch: Partial<WidgetConfig>) =>
    request<{ widgetConfig: WidgetConfig; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/widget`,
      { method: 'PUT', body: JSON.stringify(patch) }
    ),

  inviteMember: (
    tenantId: string,
    body: { name: string; email: string; role: TeamMember['role']; password: string }
  ) =>
    request<{ member: TeamMember; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/team`,
      { method: 'POST', body: JSON.stringify(body) }
    ),

  updateMember: (tenantId: string, memberId: string, patch: Partial<TeamMember>) =>
    request<{ member: TeamMember; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/team/${memberId}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  removeMember: (tenantId: string, memberId: string) =>
    request<{ workspace: TenantScopedWorkspace }>(`/api/tenants/${tenantId}/team/${memberId}`, {
      method: 'DELETE',
    }),

  createMacro: (
    tenantId: string,
    body: { shortcut: string; title: string; body: string; category: string }
  ) =>
    request<{ macro: Macro; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/macros`,
      { method: 'POST', body: JSON.stringify(body) }
    ),

  deleteMacro: (tenantId: string, macroId: string) =>
    request<{ workspace: TenantScopedWorkspace }>(`/api/tenants/${tenantId}/macros/${macroId}`, {
      method: 'DELETE',
    }),

  createConversation: (
    tenantId: string,
    body: {
      customerName: string;
      customerEmail: string;
      customerCompany: string;
      message: string;
    }
  ) =>
    request<{
      conversation: Conversation;
      aiEvaluation?: AiEvaluationResult;
      workspace: TenantScopedWorkspace;
    }>(`/api/tenants/${tenantId}/conversations`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  sendMessage: (
    tenantId: string,
    conversationId: string,
    body: {
      sender: 'customer' | 'agent' | 'internal_note';
      senderName?: string;
      senderAvatar?: string;
      content: string;
    }
  ) =>
    request<{
      conversation: Conversation;
      aiEvaluation?: AiEvaluationResult;
      workspace: TenantScopedWorkspace;
    }>(`/api/tenants/${tenantId}/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateConversation: (
    tenantId: string,
    conversationId: string,
    patch: {
      status?: Conversation['status'];
      priority?: Conversation['priority'];
      assigneeId?: string | null;
      unreadCount?: number;
      actorName?: string;
    }
  ) =>
    request<{ conversation: Conversation; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/conversations/${conversationId}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  testSandbox: (tenantId: string, query: string) =>
    request<{ evaluation: AiEvaluationResult; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/ai/sandbox`,
      { method: 'POST', body: JSON.stringify({ query }) }
    ),

  generateCopilotDraft: (tenantId: string, conversationId: string, guidance?: string) =>
    request<{ draft: string; suggestedNextStep: string; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/ai/copilot-draft`,
      { method: 'POST', body: JSON.stringify({ conversationId, guidance }) }
    ),

  runEval: (tenantId: string, mode: 'deterministic' | 'live_rag') =>
    request<{ summary: EvalRunSummary; workspace: TenantScopedWorkspace }>(
      `/api/tenants/${tenantId}/eval/run`,
      { method: 'POST', body: JSON.stringify({ mode }) }
    ),

  // Live security proof: attempts to read a different tenant ID to verify server-side 403 block
  probeCrossTenantAccess: async (
    foreignTenantId: string
  ): Promise<{ status: number; message: string }> => {
    const res = await fetch(`/api/tenants/${foreignTenantId}/kb`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(memoryAuthToken ? { Authorization: `Bearer ${memoryAuthToken}` } : {}),
      },
      body: JSON.stringify({ title: 'Probe', content: 'Probe' }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      status: res.status,
      message: typeof data?.error === 'string' ? data.error : `HTTP ${res.status}`,
    };
  },
};

/**
 * Subscribes to the tenant-scoped Server-Sent Events (SSE) stream using an
 * Authorization: Bearer header (never placing tokens in URL query strings).
 */
export function subscribeTenantEvents(
  tenantId: string,
  callbacks: {
    onWorkspaceUpdate: (workspace: TenantScopedWorkspace) => void;
    onConnectionChange: (connected: boolean) => void;
  }
): () => void {
  const controller = new AbortController();
  let stopped = false;

  async function connect() {
    const token = getAuthToken();
    if (!token || stopped) return;

    try {
      const response = await fetch(`/api/tenants/${tenantId}/events`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream',
        },
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        callbacks.onConnectionChange(false);
        return;
      }

      callbacks.onConnectionChange(true);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const dataLine = frame
            .split('\n')
            .find((line) => line.startsWith('data: '));
          if (!dataLine) continue;
          try {
            const parsed = JSON.parse(dataLine.slice(6)) as {
              workspace?: TenantScopedWorkspace;
            };
            if (parsed.workspace && parsed.workspace.tenant.id === tenantId) {
              callbacks.onWorkspaceUpdate(parsed.workspace);
            }
          } catch {
            // Ignore heartbeat or non-JSON frames
          }
        }
      }
    } catch {
      // Aborted or disconnected
    } finally {
      callbacks.onConnectionChange(false);
    }
  }

  void connect();

  return () => {
    stopped = true;
    controller.abort();
  };
}
