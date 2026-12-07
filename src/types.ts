export type TenantPlan = 'Starter' | 'Growth' | 'Enterprise';

export type MemberRole = 'Owner' | 'Admin' | 'Agent';

export type MemberAvailability = 'online' | 'away' | 'offline';

export type ConversationStatus =
  | 'ai_handling'
  | 'needs_human'
  | 'human_handling'
  | 'resolved';

export type ConversationPriority = 'low' | 'normal' | 'high' | 'urgent';

export type MessageSender = 'customer' | 'ai' | 'agent' | 'system' | 'internal_note';

export type SentimentLevel = 'positive' | 'neutral' | 'frustrated' | 'urgent';

export type GuardrailStrictness = 'strict_kb_only' | 'balanced_citations' | 'assistive';

export type AgentTone = 'professional_concise' | 'warm_empathetic' | 'technical_direct';

export type ReplyLanguage = 'auto' | 'en' | 'hi' | 'mr';

export interface RetrievedChunk {
  chunkId: string;
  articleId: string;
  articleTitle: string;
  category: string;
  text: string;
  similarity: number;
  method: 'embedding' | 'lexical';
}

export interface PiiRedactionSummary {
  type: 'email' | 'phone' | 'address' | 'card' | 'gov_id';
  count: number;
}

export interface AuthUser {
  userId: string;
  memberId: string;
  tenantId: string;
  name: string;
  email: string;
  role: MemberRole;
}

export interface PublicWorkspaceSummary {
  id: string;
  name: string;
  industry: string;
  plan: TenantPlan;
  claimed: boolean;
  defaultOwnerEmail: string;
  defaultOwnerName: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  domain: string;
  industry: string;
  plan: TenantPlan;
  publicKey: string;
  aiCreditsUsed: number;
  aiCreditsLimit: number;
  createdAt: string;
}

export interface TeamMember {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: MemberRole;
  availability: MemberAvailability;
  avatarUrl?: string;
  activeTickets: number;
}

export interface KnowledgeArticle {
  id: string;
  tenantId: string;
  title: string;
  category: string;
  content: string;
  sourceUrl?: string;
  active: boolean;
  citationCount: number;
  updatedAt: string;
}

export interface GuardrailConfig {
  tenantId: string;
  agentName: string;
  strictness: GuardrailStrictness;
  tone: AgentTone;
  replyLanguage: ReplyLanguage;
  confidenceThreshold: number;
  autoEscalateOnLowConfidence: boolean;
  autoEscalateOnFrustration: boolean;
  escalationKeywords: string[];
  prohibitedTopics: string[];
  handoffMessage: string;
  maxAiTurnsBeforeCheck: number;
}

export interface WidgetConfig {
  tenantId: string;
  brandColor: string;
  launcherLabel: string;
  greetingTitle: string;
  greetingSubtitle: string;
  placeholder: string;
  suggestedPrompts: string[];
  showAiDisclosure: boolean;
  showCitationsToCustomer: boolean;
  position: 'bottom-right' | 'bottom-left';
}

export interface Message {
  id: string;
  conversationId: string;
  sender: MessageSender;
  senderName: string;
  senderAvatar?: string;
  content: string;
  timestamp: string;
  confidence?: number;
  citedArticleIds?: string[];
  retrievedChunks?: RetrievedChunk[];
  piiRedactions?: PiiRedactionSummary[];
  escalationReason?: string;
  detectedIntent?: string;
  sentiment?: SentimentLevel;
}

export interface CustomerProfile {
  id: string;
  name: string;
  email: string;
  company: string;
  planTier: string;
  location: string;
  avatarUrl?: string;
  previousConversations: number;
}

export interface Conversation {
  id: string;
  tenantId: string;
  subject: string;
  status: ConversationStatus;
  priority: ConversationPriority;
  channel: 'widget' | 'email' | 'portal';
  customer: CustomerProfile;
  assigneeId: string | null;
  tags: string[];
  sentiment: SentimentLevel;
  aiConfidence: number | null;
  escalationReason: string | null;
  unreadCount: number;
  slaTargetMinutes: number;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
}

export interface Macro {
  id: string;
  tenantId: string;
  shortcut: string;
  title: string;
  body: string;
  category: string;
}

export interface AuditEvent {
  id: string;
  tenantId: string;
  type:
    | 'ai_resolved'
    | 'human_handoff'
    | 'kb_updated'
    | 'guardrail_updated'
    | 'role_changed'
    | 'pii_redacted'
    | 'security_blocked';
  summary: string;
  actor: string;
  timestamp: string;
}

export interface WorkspaceState {
  tenants: Tenant[];
  teamMembers: TeamMember[];
  knowledgeBase: KnowledgeArticle[];
  guardrails: Record<string, GuardrailConfig>;
  widgetConfigs: Record<string, WidgetConfig>;
  conversations: Conversation[];
  macros: Macro[];
  auditEvents: AuditEvent[];
}

/**
 * Strictly tenant-isolated snapshot returned by GET /api/state for an authenticated session.
 * Never includes records belonging to any other tenant.
 */
export interface TenantScopedWorkspace {
  tenant: Tenant;
  teamMembers: TeamMember[];
  knowledgeBase: KnowledgeArticle[];
  guardrails: GuardrailConfig;
  widgetConfig: WidgetConfig;
  conversations: Conversation[];
  macros: Macro[];
  auditEvents: AuditEvent[];
}

export interface AiEvaluationResult {
  reply: string;
  confidence: number;
  shouldEscalate: boolean;
  escalationReason: string;
  citedArticleIds: string[];
  detectedIntent: string;
  sentiment: SentimentLevel;
  boundaryNotes: string;
  retrievedChunks?: RetrievedChunk[];
  totalChunksIndexed?: number;
  piiRedactions?: PiiRedactionSummary[];
  redactedQueryPreview?: string;
}

export interface EvalCase {
  id: string;
  tenantId: string;
  language: 'en' | 'hi' | 'mr';
  category: 'in_scope' | 'out_of_scope' | 'escalation_trigger' | 'pii_redaction';
  query: string;
  expectedEscalate: boolean;
  expectedArticleId?: string;
  expectsPiiRedaction?: boolean;
  notes: string;
}

export interface EvalCaseOutcome {
  caseId: string;
  query: string;
  language: 'en' | 'hi' | 'mr';
  category: EvalCase['category'];
  expectedEscalate: boolean;
  actualEscalate: boolean;
  escalationMatched: boolean;
  citationMatched: boolean | null;
  piiRedactionMatched: boolean | null;
  confidence: number;
  topSimilarity: number;
  passed: boolean;
  reason: string;
}

export interface EvalRunSummary {
  mode: 'deterministic' | 'live_rag';
  total: number;
  passed: number;
  passRate: number;
  escalationAccuracy: number;
  piiRedactionRate: number;
  citationAccuracy: number | null;
  outcomes: EvalCaseOutcome[];
}
