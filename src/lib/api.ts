import type {
  AiEvaluationResult,
  Conversation,
  GuardrailConfig,
  KnowledgeArticle,
  Macro,
  TeamMember,
  Tenant,
  WidgetConfig,
  WorkspaceState,
} from '../types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    const error = new Error(errMsg) as Error & { payload?: unknown };
    error.payload = data;
    throw error;
  }
  return data as T;
}

export const api = {
  getState: () => request<WorkspaceState>('/api/state'),

  createTenant: (body: { name: string; domain: string; industry: string; plan: Tenant['plan'] }) =>
    request<{ tenant: Tenant; state: WorkspaceState }>('/api/tenants', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createArticle: (
    tenantId: string,
    body: { title: string; category: string; content: string; sourceUrl?: string; active?: boolean }
  ) =>
    request<{ article: KnowledgeArticle; state: WorkspaceState }>(
      `/api/tenants/${tenantId}/kb`,
      { method: 'POST', body: JSON.stringify(body) }
    ),

  updateArticle: (tenantId: string, articleId: string, patch: Partial<KnowledgeArticle>) =>
    request<{ article: KnowledgeArticle; state: WorkspaceState }>(
      `/api/tenants/${tenantId}/kb/${articleId}`,
      { method: 'PUT', body: JSON.stringify(patch) }
    ),

  deleteArticle: (tenantId: string, articleId: string) =>
    request<{ state: WorkspaceState }>(`/api/tenants/${tenantId}/kb/${articleId}`, {
      method: 'DELETE',
    }),

  updateGuardrails: (tenantId: string, patch: Partial<GuardrailConfig>) =>
    request<{ guardrails: GuardrailConfig; state: WorkspaceState }>(
      `/api/tenants/${tenantId}/guardrails`,
      { method: 'PUT', body: JSON.stringify(patch) }
    ),

  updateWidget: (tenantId: string, patch: Partial<WidgetConfig>) =>
    request<{ widgetConfig: WidgetConfig; state: WorkspaceState }>(
      `/api/tenants/${tenantId}/widget`,
      { method: 'PUT', body: JSON.stringify(patch) }
    ),

  inviteMember: (tenantId: string, body: { name: string; email: string; role: TeamMember['role'] }) =>
    request<{ member: TeamMember; state: WorkspaceState }>(`/api/tenants/${tenantId}/team`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateMember: (tenantId: string, memberId: string, patch: Partial<TeamMember>) =>
    request<{ member: TeamMember; state: WorkspaceState }>(
      `/api/tenants/${tenantId}/team/${memberId}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  removeMember: (tenantId: string, memberId: string) =>
    request<{ state: WorkspaceState }>(`/api/tenants/${tenantId}/team/${memberId}`, {
      method: 'DELETE',
    }),

  createMacro: (
    tenantId: string,
    body: { shortcut: string; title: string; body: string; category: string }
  ) =>
    request<{ macro: Macro; state: WorkspaceState }>(`/api/tenants/${tenantId}/macros`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteMacro: (tenantId: string, macroId: string) =>
    request<{ state: WorkspaceState }>(`/api/tenants/${tenantId}/macros/${macroId}`, {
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
      state: WorkspaceState;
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
      state: WorkspaceState;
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
    request<{ conversation: Conversation; state: WorkspaceState }>(
      `/api/tenants/${tenantId}/conversations/${conversationId}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),

  testSandbox: (tenantId: string, query: string) =>
    request<{ evaluation: AiEvaluationResult; state: WorkspaceState }>(
      `/api/tenants/${tenantId}/ai/sandbox`,
      { method: 'POST', body: JSON.stringify({ query }) }
    ),

  generateCopilotDraft: (tenantId: string, conversationId: string, guidance?: string) =>
    request<{ draft: string; suggestedNextStep: string; state: WorkspaceState }>(
      `/api/tenants/${tenantId}/ai/copilot-draft`,
      { method: 'POST', body: JSON.stringify({ conversationId, guidance }) }
    ),

  resetWorkspace: () => request<WorkspaceState>('/api/reset', { method: 'POST' }),
};
