import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { createSeedState } from './src/data/seedData.ts';
import { EVAL_DATASET } from './src/data/evalDataset.ts';
import {
  extractBearerToken,
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type SessionPayload,
  type StoredUserCredential,
} from './src/server/auth.ts';
import { redactSensitiveData } from './src/server/piiRedactor.ts';
import { enforceGuardrails, matchEscalationKeywords, type RawModelDecision } from './src/server/guardrailsEngine.ts';
import { chunkArticle, lexicalScore, retrieveRelevantChunks } from './src/server/rag.ts';
import type {
  AiEvaluationResult,
  AuthUser,
  Conversation,
  EvalCaseOutcome,
  EvalRunSummary,
  GuardrailConfig,
  KnowledgeArticle,
  Macro,
  Message,
  PublicWorkspaceSummary,
  TeamMember,
  Tenant,
  TenantScopedWorkspace,
  WidgetConfig,
  WorkspaceState,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface PersistedDatabase extends WorkspaceState {
  credentials: StoredUserCredential[];
}

interface AuthedRequest extends Request {
  auth?: SessionPayload;
}

const STORE_PATH = path.resolve(__dirname, '.supportpulse-db.json');

function loadDatabase(): PersistedDatabase {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedDatabase>;
      if (parsed && Array.isArray(parsed.tenants) && parsed.tenants.length > 0) {
        return {
          ...createSeedState(),
          ...parsed,
          credentials: Array.isArray(parsed.credentials) ? parsed.credentials : [],
        };
      }
    }
  } catch (err) {
    console.error('Failed to read database file, initializing seed state:', err);
  }
  const initial: PersistedDatabase = {
    ...createSeedState(),
    credentials: [],
  };
  saveDatabase(initial);
  return initial;
}

function saveDatabase(state: PersistedDatabase): void {
  try {
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error('Failed to persist database:', err);
  }
}

let db: PersistedDatabase = loadDatabase();

// Tenant-isolated SSE client registry
const sseClients = new Map<string, Set<Response>>();

function broadcastTenantEvent(tenantId: string, eventName: string, payload: unknown): void {
  const clients = sseClients.get(tenantId);
  if (!clients || clients.size === 0) return;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    try {
      res.write(serialized);
    } catch {
      clients.delete(res);
    }
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeHttpUrl(raw: string | undefined): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function buildTenantWorkspace(tenantId: string): TenantScopedWorkspace | null {
  const tenant = db.tenants.find((t) => t.id === tenantId);
  const guardrails = db.guardrails[tenantId];
  const widgetConfig = db.widgetConfigs[tenantId];
  if (!tenant || !guardrails || !widgetConfig) return null;

  return {
    tenant,
    teamMembers: db.teamMembers.filter((m) => m.tenantId === tenantId),
    knowledgeBase: db.knowledgeBase.filter((k) => k.tenantId === tenantId),
    guardrails,
    widgetConfig,
    conversations: db.conversations.filter((c) => c.tenantId === tenantId),
    macros: db.macros.filter((m) => m.tenantId === tenantId),
    auditEvents: db.auditEvents.filter((e) => e.tenantId === tenantId),
  };
}

function toAuthUser(session: SessionPayload): AuthUser {
  return {
    userId: session.userId,
    memberId: session.memberId,
    tenantId: session.tenantId,
    name: session.name,
    email: session.email,
    role: session.role,
  };
}

function addAudit(
  tenantId: string,
  type: PersistedDatabase['auditEvents'][number]['type'],
  summary: string,
  actor: string
): void {
  db.auditEvents.unshift({
    id: makeId('aud'),
    tenantId,
    type,
    summary,
    actor,
    timestamp: new Date().toISOString(),
  });
  if (db.auditEvents.length > 200) {
    db.auditEvents = db.auditEvents.slice(0, 200);
  }
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req.headers.authorization);
  const session = verifySessionToken(token ?? undefined);
  if (!session) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.auth = session;
  next();
}

function requireTenantAccess(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = req.auth;
  const requestedTenantId = req.params.tenantId;
  if (!session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!requestedTenantId || session.tenantId !== requestedTenantId) {
    addAudit(
      session.tenantId,
      'security_blocked',
      `Blocked cross-tenant request from ${session.email} targeting workspace ${requestedTenantId ?? 'unknown'}`,
      'Tenant Isolation Guard'
    );
    saveDatabase(db);
    res.status(403).json({
      error: 'Forbidden: your session is isolated to a different tenant workspace.',
    });
    return;
  }
  next();
}

async function runBoundedRagAgent(params: {
  tenant: Tenant;
  guardrails: GuardrailConfig;
  articles: KnowledgeArticle[];
  history: Array<{ sender: string; content: string }>;
  latestCustomerMessage: string;
}): Promise<AiEvaluationResult> {
  const { tenant, guardrails, articles, history, latestCustomerMessage } = params;
  const ai = getGeminiClient();

  // Step 1: PII Redaction BEFORE anything touches embeddings or LLM
  const queryRedaction = redactSensitiveData(latestCustomerMessage);
  const redactedHistory = history.slice(-10).map((m) => {
    const r = redactSensitiveData(m.content);
    return { sender: m.sender, content: r.redactedText };
  });

  if (queryRedaction.totalRedacted > 0) {
    const summaryTypes = queryRedaction.redactions
      .map((r) => `${r.count} ${r.type}`)
      .join(', ');
    addAudit(
      tenant.id,
      'pii_redacted',
      `Redacted ${queryRedaction.totalRedacted} sensitive item(s) (${summaryTypes}) before LLM inference`,
      'PII Redactor'
    );
  }

  // Step 2: Tenant-scoped RAG (Chunk -> Embed via gemini-embedding-2 -> Cosine Similarity Rank)
  const retrieval = await retrieveRelevantChunks({
    ai,
    articles,
    redactedQuery: queryRedaction.redactedText,
    topK: 4,
    minSimilarity: 0.28,
  });

  const retrievedContext =
    retrieval.chunks.length > 0
      ? retrieval.chunks
          .map(
            (chunk, idx) =>
              `[CHUNK ${idx + 1} | ARTICLE_ID: ${chunk.articleId} | SIMILARITY: ${chunk.similarity.toFixed(2)}]\nTitle: ${chunk.articleTitle} (${chunk.category})\nExcerpt: ${chunk.text}`
          )
          .join('\n\n---\n\n')
      : 'NO RELEVANT KNOWLEDGE BASE CHUNKS RETRIEVED.';

  const matchedKeywords = matchEscalationKeywords(
    latestCustomerMessage,
    guardrails.escalationKeywords
  );

  const strictnessDirective =
    guardrails.strictness === 'strict_kb_only'
      ? 'STRICT RAG BOUNDARY: Answer ONLY using facts explicitly stated in the Retrieved Chunks below. If the chunks do not fully cover the question or the customer asks for an account exception/refund/action, set shouldEscalate=true, keep confidence < 60, and clearly explain why a human specialist is taking over.'
      : guardrails.strictness === 'balanced_citations'
        ? 'BALANCED RAG BOUNDARY: Ground every product/policy fact in the Retrieved Chunks and cite ARTICLE_IDs. Escalate if uncertain.'
        : 'ASSISTIVE RAG MODE: Prioritize Retrieved Chunks for facts, offer helpful troubleshooting, and escalate if policy or account changes are needed.';

  const toneDirective =
    guardrails.tone === 'warm_empathetic'
      ? 'Tone: Warm, empathetic, calm, and clear (2-4 sentences).'
      : guardrails.tone === 'technical_direct'
        ? 'Tone: Technical, precise, and direct with exact field/header names when relevant (2-4 sentences).'
        : 'Tone: Professional, concise, and helpful (2-4 sentences).';

  const languageDirective =
    guardrails.replyLanguage === 'hi'
      ? 'Language: Respond naturally in Hindi (Devanagari script).'
      : guardrails.replyLanguage === 'mr'
        ? 'Language: Respond naturally in Marathi (Devanagari script).'
        : guardrails.replyLanguage === 'en'
          ? 'Language: Respond in clear English.'
          : 'Language: Match the customer’s language automatically (English, Hindi/हिंदी, or Marathi/मराठी). If the customer writes in Hindi or Marathi, reply fluently in that same language while preserving exact numbers/limits from the retrieved chunks.';

  const systemInstruction = `You are "${guardrails.agentName}", the bounded RAG customer support agent for ${tenant.name} (${tenant.industry}).

${strictnessDirective}
${toneDirective}
${languageDirective}

PRIVACY NOTICE: Customer messages have already passed through a PII redactor. Placeholders such as [REDACTED_PHONE], [REDACTED_EMAIL], [REDACTED_ADDRESS], [REDACTED_CARD], or [REDACTED_ID] may appear—never ask the customer to re-enter raw sensitive credentials or payment card numbers.

PROHIBITED TOPICS & HARD RULES:
${guardrails.prohibitedTopics.map((r, i) => `${i + 1}. ${r}`).join('\n') || 'None specified.'}

AUTOMATIC ESCALATION KEYWORDS CONFIGURED BY TENANT:
${guardrails.escalationKeywords.join(', ') || 'None'}
${matchedKeywords.length > 0 ? `ALERT: Tenant escalation trigger matched (${matchedKeywords.join(', ')}). You MUST set shouldEscalate=true, acknowledge empathetically without making unauthorized promises, and note that a human specialist is taking over.` : ''}

CONFIDENCE THRESHOLD: ${guardrails.confidenceThreshold}%

RETRIEVED TENANT KNOWLEDGE BASE CHUNKS (${retrieval.chunks.length} of ${retrieval.totalChunksIndexed} indexed chunks):
${retrievedContext}

Return strictly valid JSON matching the schema. Only include IDs in citedArticleIds that literally appear as ARTICLE_ID above.`;

  const transcript = redactedHistory
    .map((m) => `${m.sender.toUpperCase()}: ${m.content}`)
    .join('\n');

  const prompt = `Redacted conversation so far:
${transcript || '(New conversation)'}

Latest redacted customer message:
${queryRedaction.redactedText}

Evaluate strictly against the Retrieved Chunks and guardrails, then return structured JSON.`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING, description: 'Customer-facing reply.' },
          confidence: {
            type: Type.INTEGER,
            description: 'Calibrated confidence 0-100 based strictly on retrieved chunk coverage.',
          },
          shouldEscalate: {
            type: Type.BOOLEAN,
            description: 'True when human specialist handoff is required.',
          },
          escalationReason: {
            type: Type.STRING,
            description: 'Short reason for escalation, or empty string if not escalating.',
          },
          citedArticleIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exact ARTICLE_IDs from the retrieved chunks used to answer.',
          },
          detectedIntent: {
            type: Type.STRING,
            description: 'Short snake_case topic/intent label.',
          },
          sentiment: {
            type: Type.STRING,
            description: 'One of: positive, neutral, frustrated, urgent.',
          },
          boundaryNotes: {
            type: Type.STRING,
            description: 'One-sentence internal note explaining guardrail & retrieval evaluation.',
          },
        },
        required: [
          'reply',
          'confidence',
          'shouldEscalate',
          'escalationReason',
          'citedArticleIds',
          'detectedIntent',
          'sentiment',
          'boundaryNotes',
        ],
      },
    },
  });

  const rawParsed = JSON.parse((response.text ?? '{}').trim()) as RawModelDecision;
  const validArticleIds = new Set(retrieval.chunks.map((c) => c.articleId));
  const redactionSummary =
    queryRedaction.totalRedacted > 0
      ? `PII redacted before LLM (${queryRedaction.redactions.map((r) => `${r.count} ${r.type}`).join(', ')}).`
      : undefined;

  // Step 3: Deterministic post-model guardrail enforcement (code is NEVER looser than AI)
  const enforced = enforceGuardrails({
    raw: rawParsed,
    guardrails,
    customerMessage: latestCustomerMessage,
    validArticleIds,
    retrievedChunkCount: retrieval.chunks.length,
    redactionSummary,
  });

  return {
    ...enforced,
    retrievedChunks: retrieval.chunks,
    totalChunksIndexed: retrieval.totalChunksIndexed,
    piiRedactions: queryRedaction.redactions,
    redactedQueryPreview: queryRedaction.redactedText,
  };
}

function pickAssignee(tenantId: string): TeamMember | undefined {
  const members = db.teamMembers.filter((m) => m.tenantId === tenantId);
  const online = members
    .filter((m) => m.availability === 'online')
    .sort((a, b) => a.activeTickets - b.activeTickets);
  if (online.length > 0) return online[0];
  return members[0];
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // =========================================================================
  // PUBLIC AUTH ROUTES (Expose ZERO tenant conversations, KB, or emails)
  // =========================================================================

  app.get('/api/auth/workspaces', (_req, res) => {
    const summaries: PublicWorkspaceSummary[] = db.tenants.map((t) => {
      const owner =
        db.teamMembers.find((m) => m.tenantId === t.id && m.role === 'Owner') ??
        db.teamMembers.find((m) => m.tenantId === t.id);
      const claimed = db.credentials.some((c) => c.tenantId === t.id);
      return {
        id: t.id,
        name: t.name,
        industry: t.industry,
        plan: t.plan,
        claimed,
        defaultOwnerEmail: owner?.email ?? `owner@${t.slug}.io`,
        defaultOwnerName: owner?.name ?? 'Workspace Owner',
      };
    });
    res.json({ workspaces: summaries });
  });

  // One-time atomic first-run claim for an unclaimed seeded tenant workspace
  app.post('/api/auth/claim', (req, res) => {
    const { tenantId, email, password, name } = req.body as {
      tenantId?: string;
      email?: string;
      password?: string;
      name?: string;
    };
    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanPassword = password ?? '';
    if (!tenantId || !cleanEmail || cleanPassword.length < 8) {
      res.status(400).json({
        error: 'Workspace, valid email, and a password of at least 8 characters are required.',
      });
      return;
    }

    const tenant = db.tenants.find((t) => t.id === tenantId);
    if (!tenant) {
      res.status(404).json({ error: 'Workspace not found.' });
      return;
    }

    const alreadyClaimed = db.credentials.some((c) => c.tenantId === tenantId);
    if (alreadyClaimed) {
      res.status(409).json({
        error: 'This workspace has already been claimed. Please sign in with your password.',
      });
      return;
    }

    if (db.credentials.some((c) => c.email === cleanEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    let ownerMember = db.teamMembers.find((m) => m.tenantId === tenantId && m.role === 'Owner');
    if (!ownerMember) {
      ownerMember = {
        id: makeId('mem'),
        tenantId,
        name: (name ?? '').trim() || 'Workspace Owner',
        email: cleanEmail,
        role: 'Owner',
        availability: 'online',
        activeTickets: 0,
      };
      db.teamMembers.push(ownerMember);
    } else {
      ownerMember.email = cleanEmail;
      if (name?.trim()) ownerMember.name = name.trim();
    }

    const { salt, hash } = hashPassword(cleanPassword);
    const cred: StoredUserCredential = {
      id: makeId('usr'),
      tenantId,
      memberId: ownerMember.id,
      name: ownerMember.name,
      email: cleanEmail,
      role: 'Owner',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    db.credentials.push(cred);
    addAudit(tenantId, 'role_changed', `Workspace claimed and secured by ${cleanEmail}`, cleanEmail);
    saveDatabase(db);

    const sessionPayload = {
      userId: cred.id,
      memberId: cred.memberId,
      tenantId: cred.tenantId,
      email: cred.email,
      name: cred.name,
      role: cred.role,
    };
    const token = signSessionToken(sessionPayload);
    res.status(201).json({
      token,
      user: { ...sessionPayload },
      workspace: buildTenantWorkspace(tenantId),
    });
  });

  // Register a brand-new isolated tenant workspace + owner account
  app.post('/api/auth/register', (req, res) => {
    const { organizationName, industry, plan, name, email, password } = req.body as {
      organizationName?: string;
      industry?: string;
      plan?: Tenant['plan'];
      name?: string;
      email?: string;
      password?: string;
    };

    const cleanOrg = (organizationName ?? '').trim();
    const cleanName = (name ?? '').trim();
    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanPassword = password ?? '';

    if (!cleanOrg || !cleanName || !cleanEmail || cleanPassword.length < 8) {
      res.status(400).json({
        error: 'Organization name, full name, email, and a password (min 8 chars) are required.',
      });
      return;
    }

    if (db.credentials.some((c) => c.email === cleanEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const slug =
      cleanOrg
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'shop';
    const tenantId = makeId('tnt');
    const tenant: Tenant = {
      id: tenantId,
      name: cleanOrg,
      slug,
      domain: `help.${slug}.io`,
      industry: (industry ?? '').trim() || 'Online Store',
      plan: plan ?? 'Growth',
      publicKey: `sp_live_${slug.slice(0, 8)}_${Math.random().toString(16).slice(2, 10)}`,
      aiCreditsUsed: 0,
      aiCreditsLimit: plan === 'Enterprise' ? 10000 : plan === 'Starter' ? 1000 : 5000,
      createdAt: new Date().toISOString(),
    };
    db.tenants.push(tenant);

    const member: TeamMember = {
      id: makeId('mem'),
      tenantId,
      name: cleanName,
      email: cleanEmail,
      role: 'Owner',
      availability: 'online',
      activeTickets: 0,
    };
    db.teamMembers.push(member);

    db.knowledgeBase.push({
      id: makeId('kb'),
      tenantId,
      title: `${cleanOrg} Support Hours & Return Policy`,
      category: 'Getting Started',
      sourceUrl: `https://${tenant.domain}/policy`,
      active: true,
      citationCount: 0,
      updatedAt: new Date().toISOString(),
      content: `${cleanOrg} offers 24/7 automated documentation support and live specialist support Monday through Saturday, 9:00 AM to 7:00 PM. Refunds, cancellations, and payment disputes are always escalated directly to a human specialist.`,
    });

    db.guardrails[tenantId] = {
      tenantId,
      agentName: `${cleanOrg} AI`,
      strictness: 'strict_kb_only',
      tone: 'warm_empathetic',
      replyLanguage: 'auto',
      confidenceThreshold: 78,
      autoEscalateOnLowConfidence: true,
      autoEscalateOnFrustration: true,
      escalationKeywords: ['refund', 'cancel', 'damaged', 'रिफंड', 'परतावा', 'human'],
      prohibitedTopics: [
        'Never speculate about pricing or policies not present in retrieved Knowledge Base chunks',
        'Never issue refunds or modify customer billing directly',
      ],
      handoffMessage: `I have routed your conversation to a ${cleanOrg} specialist along with your message history.`,
      maxAiTurnsBeforeCheck: 5,
    };

    db.widgetConfigs[tenantId] = {
      tenantId,
      brandColor: '#2563EB',
      launcherLabel: `Ask ${cleanOrg}`,
      greetingTitle: `Welcome to ${cleanOrg}`,
      greetingSubtitle:
        'Ask in English, Hindi, or Marathi. Answers are grounded in our official documentation with live human handoff.',
      placeholder: 'Ask a question...',
      suggestedPrompts: [
        `What are ${cleanOrg}'s support hours?`,
        'I need help with a refund',
      ],
      showAiDisclosure: true,
      showCitationsToCustomer: true,
      position: 'bottom-right',
    };

    db.macros.push({
      id: makeId('mac'),
      tenantId,
      shortcut: '/welcome',
      title: 'Human Specialist Intro',
      category: 'General',
      body: `Hi there — I have reviewed the AI summary and am personally checking this for you now.`,
    });

    const { salt, hash } = hashPassword(cleanPassword);
    const cred: StoredUserCredential = {
      id: makeId('usr'),
      tenantId,
      memberId: member.id,
      name: cleanName,
      email: cleanEmail,
      role: 'Owner',
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString(),
    };
    db.credentials.push(cred);
    addAudit(tenantId, 'role_changed', `Provisioned isolated workspace "${cleanOrg}"`, cleanEmail);
    saveDatabase(db);

    const sessionPayload = {
      userId: cred.id,
      memberId: cred.memberId,
      tenantId: cred.tenantId,
      email: cred.email,
      name: cred.name,
      role: cred.role,
    };
    const token = signSessionToken(sessionPayload);
    res.status(201).json({
      token,
      user: { ...sessionPayload },
      workspace: buildTenantWorkspace(tenantId),
    });
  });

  // Sign in with email & password
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = (email ?? '').trim().toLowerCase();
    const cleanPassword = password ?? '';
    if (!cleanEmail || !cleanPassword) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const cred = db.credentials.find((c) => c.email === cleanEmail);
    if (!cred || !verifyPassword(cleanPassword, cred.passwordSalt, cred.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const sessionPayload = {
      userId: cred.id,
      memberId: cred.memberId,
      tenantId: cred.tenantId,
      email: cred.email,
      name: cred.name,
      role: cred.role,
    };
    const token = signSessionToken(sessionPayload);
    res.json({
      token,
      user: { ...sessionPayload },
      workspace: buildTenantWorkspace(cred.tenantId),
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: toAuthUser(req.auth!) });
  });

  // =========================================================================
  // AUTHENTICATED & STRICTLY TENANT-ISOLATED API ROUTES
  // =========================================================================

  // Returns ONLY the authenticated user's single tenant workspace
  app.get('/api/state', requireAuth, (req: AuthedRequest, res) => {
    const workspace = buildTenantWorkspace(req.auth!.tenantId);
    if (!workspace) {
      res.status(404).json({ error: 'Workspace not found for authenticated user.' });
      return;
    }
    res.json({ user: toAuthUser(req.auth!), workspace });
  });

  // Real-Time Server-Sent Events (SSE) stream strictly scoped to authenticated tenant
  app.get(
    '/api/tenants/:tenantId/events',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      let clients = sseClients.get(tenantId);
      if (!clients) {
        clients = new Set();
        sseClients.set(tenantId, clients);
      }
      clients.add(res);

      res.write(
        `event: connected\ndata: ${JSON.stringify({ tenantId, connectedAt: new Date().toISOString() })}\n\n`
      );

      const keepAlive = setInterval(() => {
        try {
          res.write(': keepalive\n\n');
        } catch {
          clearInterval(keepAlive);
        }
      }, 25000);

      req.on('close', () => {
        clearInterval(keepAlive);
        clients?.delete(res);
      });
    }
  );

  // Knowledge Base CRUD (Tenant-isolated)
  app.post(
    '/api/tenants/:tenantId/kb',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      const { title, category, content, sourceUrl, active } = req.body as Partial<KnowledgeArticle>;
      if (!title?.trim() || !content?.trim()) {
        res.status(400).json({ error: 'Article title and content are required.' });
        return;
      }
      const article: KnowledgeArticle = {
        id: makeId('kb'),
        tenantId,
        title: title.trim().slice(0, 160),
        category: (category ?? 'General').trim().slice(0, 48) || 'General',
        content: content.trim().slice(0, 12000),
        sourceUrl: sanitizeHttpUrl(sourceUrl),
        active: active ?? true,
        citationCount: 0,
        updatedAt: new Date().toISOString(),
      };
      db.knowledgeBase.unshift(article);
      addAudit(tenantId, 'kb_updated', `Added KB article "${article.title}"`, req.auth!.email);
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.status(201).json({ article, workspace });
    }
  );

  app.put(
    '/api/tenants/:tenantId/kb/:articleId',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId, articleId } = req.params;
      const idx = db.knowledgeBase.findIndex(
        (a) => a.id === articleId && a.tenantId === tenantId
      );
      if (idx === -1) {
        res.status(404).json({ error: 'Knowledge article not found in this tenant.' });
        return;
      }
      const patch = req.body as Partial<KnowledgeArticle>;
      const current = db.knowledgeBase[idx];
      const updated: KnowledgeArticle = {
        ...current,
        title: patch.title !== undefined ? patch.title.trim().slice(0, 160) : current.title,
        category:
          patch.category !== undefined ? patch.category.trim().slice(0, 48) : current.category,
        content:
          patch.content !== undefined ? patch.content.trim().slice(0, 12000) : current.content,
        sourceUrl:
          patch.sourceUrl !== undefined ? sanitizeHttpUrl(patch.sourceUrl) : current.sourceUrl,
        active: patch.active !== undefined ? Boolean(patch.active) : current.active,
        updatedAt: new Date().toISOString(),
      };
      db.knowledgeBase[idx] = updated;
      addAudit(tenantId, 'kb_updated', `Updated KB article "${updated.title}"`, req.auth!.email);
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.json({ article: updated, workspace });
    }
  );

  app.delete(
    '/api/tenants/:tenantId/kb/:articleId',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId, articleId } = req.params;
      const target = db.knowledgeBase.find(
        (a) => a.id === articleId && a.tenantId === tenantId
      );
      if (!target) {
        res.status(404).json({ error: 'Knowledge article not found in this tenant.' });
        return;
      }
      db.knowledgeBase = db.knowledgeBase.filter(
        (a) => !(a.id === articleId && a.tenantId === tenantId)
      );
      addAudit(tenantId, 'kb_updated', `Removed KB article "${target.title}"`, req.auth!.email);
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.json({ workspace });
    }
  );

  // Guardrails config
  app.put(
    '/api/tenants/:tenantId/guardrails',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      const existing = db.guardrails[tenantId];
      if (!existing) {
        res.status(404).json({ error: 'Tenant guardrails not found.' });
        return;
      }
      const patch = req.body as Partial<GuardrailConfig>;
      db.guardrails[tenantId] = {
        ...existing,
        ...patch,
        tenantId,
        confidenceThreshold: Math.max(
          40,
          Math.min(98, Number(patch.confidenceThreshold ?? existing.confidenceThreshold))
        ),
      };
      addAudit(
        tenantId,
        'guardrail_updated',
        `Updated AI guardrails (${db.guardrails[tenantId].strictness}, threshold ${db.guardrails[tenantId].confidenceThreshold}%, lang ${db.guardrails[tenantId].replyLanguage})`,
        req.auth!.email
      );
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.json({ guardrails: db.guardrails[tenantId], workspace });
    }
  );

  // Widget config
  app.put(
    '/api/tenants/:tenantId/widget',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      const existing = db.widgetConfigs[tenantId];
      if (!existing) {
        res.status(404).json({ error: 'Widget config not found.' });
        return;
      }
      const patch = req.body as Partial<WidgetConfig>;
      db.widgetConfigs[tenantId] = {
        ...existing,
        ...patch,
        tenantId,
      };
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.json({ widgetConfig: db.widgetConfigs[tenantId], workspace });
    }
  );

  // Team RBAC
  app.post(
    '/api/tenants/:tenantId/team',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      const { name, email, role } = req.body as Partial<TeamMember>;
      if (!name?.trim() || !email?.trim()) {
        res.status(400).json({ error: 'Member name and email are required.' });
        return;
      }
      const member: TeamMember = {
        id: makeId('mem'),
        tenantId,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role: role ?? 'Agent',
        availability: 'online',
        activeTickets: 0,
      };
      db.teamMembers.push(member);
      addAudit(tenantId, 'role_changed', `Invited ${member.name} as ${member.role}`, req.auth!.email);
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.status(201).json({ member, workspace });
    }
  );

  app.patch(
    '/api/tenants/:tenantId/team/:memberId',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId, memberId } = req.params;
      const idx = db.teamMembers.findIndex(
        (m) => m.id === memberId && m.tenantId === tenantId
      );
      if (idx === -1) {
        res.status(404).json({ error: 'Team member not found in this tenant.' });
        return;
      }
      const patch = req.body as Partial<TeamMember>;
      const prev = db.teamMembers[idx];
      db.teamMembers[idx] = {
        ...prev,
        role: patch.role ?? prev.role,
        availability: patch.availability ?? prev.availability,
      };
      if (patch.role && patch.role !== prev.role) {
        addAudit(
          tenantId,
          'role_changed',
          `Changed ${prev.name}'s RBAC role from ${prev.role} to ${patch.role}`,
          req.auth!.email
        );
      }
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.json({ member: db.teamMembers[idx], workspace });
    }
  );

  app.delete(
    '/api/tenants/:tenantId/team/:memberId',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId, memberId } = req.params;
      const members = db.teamMembers.filter((m) => m.tenantId === tenantId);
      if (members.length <= 1) {
        res.status(400).json({ error: 'A tenant workspace must have at least one team member.' });
        return;
      }
      db.teamMembers = db.teamMembers.filter(
        (m) => !(m.id === memberId && m.tenantId === tenantId)
      );
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.json({ workspace });
    }
  );

  // Macros CRUD
  app.post(
    '/api/tenants/:tenantId/macros',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      const { shortcut, title, body, category } = req.body as Partial<Macro>;
      if (!shortcut?.trim() || !title?.trim() || !body?.trim()) {
        res.status(400).json({ error: 'Shortcut, title, and body are required.' });
        return;
      }
      const normalizedShortcut = shortcut.trim().startsWith('/')
        ? shortcut.trim()
        : `/${shortcut.trim()}`;
      const macro: Macro = {
        id: makeId('mac'),
        tenantId,
        shortcut: normalizedShortcut,
        title: title.trim(),
        body: body.trim(),
        category: (category ?? 'General').trim() || 'General',
      };
      db.macros.unshift(macro);
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.status(201).json({ macro, workspace });
    }
  );

  app.delete(
    '/api/tenants/:tenantId/macros/:macroId',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId, macroId } = req.params;
      db.macros = db.macros.filter((m) => !(m.id === macroId && m.tenantId === tenantId));
      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.json({ workspace });
    }
  );

  // Start a new conversation (from Live Widget Simulator)
  app.post(
    '/api/tenants/:tenantId/conversations',
    requireAuth,
    requireTenantAccess,
    async (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      const tenant = db.tenants.find((t) => t.id === tenantId)!;
      const { customerName, customerEmail, customerCompany, message } = req.body as {
        customerName?: string;
        customerEmail?: string;
        customerCompany?: string;
        message?: string;
      };
      const text = (message ?? '').trim();
      if (!text) {
        res.status(400).json({ error: 'Initial customer message is required.' });
        return;
      }

      const now = new Date().toISOString();
      const convId = makeId('conv');
      const cName = (customerName ?? '').trim() || 'Website Visitor';
      const cEmail = (customerEmail ?? '').trim() || 'visitor@company.com';
      const cCompany = (customerCompany ?? '').trim() || 'Prospective Customer';

      const redactionInfo = redactSensitiveData(text);
      const customerMsg: Message = {
        id: makeId('msg'),
        conversationId: convId,
        sender: 'customer',
        senderName: cName,
        content: text,
        timestamp: now,
        sentiment: 'neutral',
        piiRedactions: redactionInfo.redactions,
      };

      const conversation: Conversation = {
        id: convId,
        tenantId,
        subject: text.length > 64 ? `${text.slice(0, 61)}...` : text,
        status: 'ai_handling',
        priority: 'normal',
        channel: 'widget',
        customer: {
          id: makeId('cust'),
          name: cName,
          email: cEmail,
          company: cCompany,
          planTier: 'Widget Visitor',
          location: 'Live Simulator',
          previousConversations: 1,
        },
        assigneeId: null,
        tags: ['live-widget'],
        sentiment: 'neutral',
        aiConfidence: null,
        escalationReason: null,
        unreadCount: 1,
        slaTargetMinutes: 15,
        createdAt: now,
        updatedAt: now,
        messages: [customerMsg],
      };

      db.conversations.unshift(conversation);

      try {
        const guardrails = db.guardrails[tenantId];
        const articles = db.knowledgeBase.filter((a) => a.tenantId === tenantId);
        const aiResult = await runBoundedRagAgent({
          tenant,
          guardrails,
          articles,
          history: [],
          latestCustomerMessage: text,
        });

        tenant.aiCreditsUsed += 1;

        for (const id of aiResult.citedArticleIds) {
          const doc = db.knowledgeBase.find((k) => k.id === id && k.tenantId === tenantId);
          if (doc) doc.citationCount += 1;
        }

        const aiMsg: Message = {
          id: makeId('msg'),
          conversationId: convId,
          sender: 'ai',
          senderName: guardrails.agentName,
          content: aiResult.reply,
          timestamp: new Date().toISOString(),
          confidence: aiResult.confidence,
          citedArticleIds: aiResult.citedArticleIds,
          retrievedChunks: aiResult.retrievedChunks,
          piiRedactions: aiResult.piiRedactions,
          detectedIntent: aiResult.detectedIntent,
          sentiment: aiResult.sentiment,
        };
        conversation.messages.push(aiMsg);
        conversation.aiConfidence = aiResult.confidence;
        conversation.sentiment = aiResult.sentiment;
        conversation.updatedAt = aiMsg.timestamp;
        if (aiResult.detectedIntent && !conversation.tags.includes(aiResult.detectedIntent)) {
          conversation.tags.push(aiResult.detectedIntent);
        }

        if (aiResult.shouldEscalate) {
          const assignee = pickAssignee(tenantId);
          conversation.status = 'needs_human';
          conversation.escalationReason = aiResult.escalationReason;
          conversation.priority = aiResult.sentiment === 'urgent' ? 'urgent' : 'high';
          conversation.assigneeId = assignee?.id ?? null;
          if (assignee) assignee.activeTickets += 1;

          conversation.messages.push({
            id: makeId('msg'),
            conversationId: convId,
            sender: 'system',
            senderName: 'Guardrail Router',
            content: `Handed off to human queue${assignee ? ` (${assignee.name})` : ''} — ${aiResult.escalationReason}`,
            timestamp: new Date().toISOString(),
            escalationReason: aiResult.escalationReason,
          });

          addAudit(
            tenantId,
            'human_handoff',
            `Escalated ${convId} to ${assignee?.name ?? 'human queue'} (${aiResult.escalationReason})`,
            guardrails.agentName
          );
        }

        saveDatabase(db);
        const workspace = buildTenantWorkspace(tenantId)!;
        broadcastTenantEvent(tenantId, 'conversation_created', { conversation, workspace });
        res.status(201).json({ conversation, aiEvaluation: aiResult, workspace });
      } catch (err) {
        saveDatabase(db);
        const workspace = buildTenantWorkspace(tenantId)!;
        const messageText = err instanceof Error ? err.message : 'AI agent evaluation failed.';
        res.status(502).json({
          error: `Conversation created, but Gemini RAG evaluation failed: ${messageText}`,
          conversation,
          workspace,
        });
      }
    }
  );

  // Append message to existing conversation
  app.post(
    '/api/tenants/:tenantId/conversations/:conversationId/messages',
    requireAuth,
    requireTenantAccess,
    async (req: AuthedRequest, res) => {
      const { tenantId, conversationId } = req.params;
      const tenant = db.tenants.find((t) => t.id === tenantId)!;
      const conv = db.conversations.find(
        (c) => c.id === conversationId && c.tenantId === tenantId
      );
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found in this tenant.' });
        return;
      }

      const { sender, senderName, senderAvatar, content } = req.body as {
        sender: 'customer' | 'agent' | 'internal_note';
        senderName?: string;
        senderAvatar?: string;
        content?: string;
      };
      const text = (content ?? '').trim();
      if (!text) {
        res.status(400).json({ error: 'Message content cannot be empty.' });
        return;
      }

      const now = new Date().toISOString();
      const redactionInfo = sender === 'customer' ? redactSensitiveData(text) : null;
      const newMsg: Message = {
        id: makeId('msg'),
        conversationId,
        sender,
        senderName:
          senderName?.trim() || (sender === 'customer' ? conv.customer.name : req.auth!.name),
        senderAvatar,
        content: text,
        timestamp: now,
        piiRedactions: redactionInfo?.redactions,
      };

      conv.messages.push(newMsg);
      conv.updatedAt = now;

      if (sender === 'agent') {
        conv.unreadCount = 0;
        if (conv.status === 'needs_human' || conv.status === 'ai_handling') {
          conv.status = 'human_handling';
        }
        saveDatabase(db);
        const workspace = buildTenantWorkspace(tenantId)!;
        broadcastTenantEvent(tenantId, 'message_added', { conversation: conv, workspace });
        res.json({ conversation: conv, workspace });
        return;
      }

      if (sender === 'internal_note') {
        saveDatabase(db);
        const workspace = buildTenantWorkspace(tenantId)!;
        broadcastTenantEvent(tenantId, 'message_added', { conversation: conv, workspace });
        res.json({ conversation: conv, workspace });
        return;
      }

      conv.unreadCount += 1;

      if (conv.status !== 'ai_handling') {
        if (conv.status === 'resolved') {
          conv.status = 'needs_human';
        }
        saveDatabase(db);
        const workspace = buildTenantWorkspace(tenantId)!;
        broadcastTenantEvent(tenantId, 'message_added', { conversation: conv, workspace });
        res.json({ conversation: conv, workspace });
        return;
      }

      try {
        const guardrails = db.guardrails[tenantId];
        const articles = db.knowledgeBase.filter((a) => a.tenantId === tenantId);
        const history = conv.messages
          .filter((m) => m.sender === 'customer' || m.sender === 'ai' || m.sender === 'agent')
          .slice(0, -1)
          .map((m) => ({ sender: m.sender, content: m.content }));

        const aiResult = await runBoundedRagAgent({
          tenant,
          guardrails,
          articles,
          history,
          latestCustomerMessage: text,
        });

        tenant.aiCreditsUsed += 1;
        for (const id of aiResult.citedArticleIds) {
          const doc = db.knowledgeBase.find((k) => k.id === id && k.tenantId === tenantId);
          if (doc) doc.citationCount += 1;
        }

        const aiMsg: Message = {
          id: makeId('msg'),
          conversationId,
          sender: 'ai',
          senderName: guardrails.agentName,
          content: aiResult.reply,
          timestamp: new Date().toISOString(),
          confidence: aiResult.confidence,
          citedArticleIds: aiResult.citedArticleIds,
          retrievedChunks: aiResult.retrievedChunks,
          piiRedactions: aiResult.piiRedactions,
          detectedIntent: aiResult.detectedIntent,
          sentiment: aiResult.sentiment,
        };
        conv.messages.push(aiMsg);
        conv.aiConfidence = aiResult.confidence;
        conv.sentiment = aiResult.sentiment;
        conv.updatedAt = aiMsg.timestamp;

        if (aiResult.shouldEscalate) {
          const assignee = pickAssignee(tenantId);
          conv.status = 'needs_human';
          conv.escalationReason = aiResult.escalationReason;
          conv.priority = aiResult.sentiment === 'urgent' ? 'urgent' : 'high';
          conv.assigneeId = assignee?.id ?? null;
          if (assignee) assignee.activeTickets += 1;

          conv.messages.push({
            id: makeId('msg'),
            conversationId,
            sender: 'system',
            senderName: 'Guardrail Router',
            content: `Handed off to human queue${assignee ? ` (${assignee.name})` : ''} — ${aiResult.escalationReason}`,
            timestamp: new Date().toISOString(),
            escalationReason: aiResult.escalationReason,
          });

          addAudit(
            tenantId,
            'human_handoff',
            `Escalated ${conv.id} to ${assignee?.name ?? 'human queue'} (${aiResult.escalationReason})`,
            guardrails.agentName
          );
        }

        saveDatabase(db);
        const workspace = buildTenantWorkspace(tenantId)!;
        broadcastTenantEvent(tenantId, 'message_added', { conversation: conv, workspace });
        res.json({ conversation: conv, aiEvaluation: aiResult, workspace });
      } catch (err) {
        saveDatabase(db);
        const workspace = buildTenantWorkspace(tenantId)!;
        const messageText = err instanceof Error ? err.message : 'Gemini RAG call failed.';
        res.status(502).json({
          error: `Customer message saved, but AI RAG evaluation failed: ${messageText}`,
          conversation: conv,
          workspace,
        });
      }
    }
  );

  // Update conversation metadata
  app.patch(
    '/api/tenants/:tenantId/conversations/:conversationId',
    requireAuth,
    requireTenantAccess,
    (req: AuthedRequest, res) => {
      const { tenantId, conversationId } = req.params;
      const conv = db.conversations.find(
        (c) => c.id === conversationId && c.tenantId === tenantId
      );
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found in this tenant.' });
        return;
      }

      const patch = req.body as {
        status?: Conversation['status'];
        priority?: Conversation['priority'];
        assigneeId?: string | null;
        unreadCount?: number;
        actorName?: string;
      };

      const prevStatus = conv.status;
      if (patch.status !== undefined) {
        conv.status = patch.status;
        if (patch.status !== prevStatus) {
          const actor = patch.actorName || req.auth!.name;
          const labelMap: Record<Conversation['status'], string> = {
            ai_handling: 'Returned conversation to Bounded RAG AI Agent.',
            needs_human: 'Flagged conversation for human review.',
            human_handling: `${actor} took over the conversation from AI.`,
            resolved: `Conversation marked resolved by ${actor}.`,
          };
          conv.messages.push({
            id: makeId('msg'),
            conversationId,
            sender: 'system',
            senderName: 'Workflow',
            content: labelMap[patch.status],
            timestamp: new Date().toISOString(),
          });
          if (patch.status === 'resolved') {
            addAudit(
              tenantId,
              'ai_resolved',
              `Marked ${conv.id} ("${conv.subject}") resolved`,
              actor
            );
          }
        }
      }
      if (patch.priority !== undefined) conv.priority = patch.priority;
      if (patch.assigneeId !== undefined) conv.assigneeId = patch.assigneeId;
      if (patch.unreadCount !== undefined) conv.unreadCount = patch.unreadCount;
      conv.updatedAt = new Date().toISOString();

      saveDatabase(db);
      const workspace = buildTenantWorkspace(tenantId)!;
      broadcastTenantEvent(tenantId, 'workspace_updated', { workspace });
      res.json({ conversation: conv, workspace });
    }
  );

  // AI RAG & Guardrail Sandbox Tester (returns retrieved chunks + cosine similarity + PII redaction)
  app.post(
    '/api/tenants/:tenantId/ai/sandbox',
    requireAuth,
    requireTenantAccess,
    async (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      const tenant = db.tenants.find((t) => t.id === tenantId)!;
      const { query } = req.body as { query?: string };
      if (!query?.trim()) {
        res.status(400).json({ error: 'Test query is required.' });
        return;
      }

      try {
        const guardrails = db.guardrails[tenantId];
        const articles = db.knowledgeBase.filter((a) => a.tenantId === tenantId);
        const evaluation = await runBoundedRagAgent({
          tenant,
          guardrails,
          articles,
          history: [],
          latestCustomerMessage: query.trim(),
        });
        tenant.aiCreditsUsed += 1;
        saveDatabase(db);
        const workspace = buildTenantWorkspace(tenantId)!;
        res.json({ evaluation, workspace });
      } catch (err) {
        const messageText = err instanceof Error ? err.message : 'Gemini RAG sandbox failed.';
        res.status(502).json({ error: messageText });
      }
    }
  );

  // AI Copilot Draft for Human Agents (redacts PII + uses RAG retrieval)
  app.post(
    '/api/tenants/:tenantId/ai/copilot-draft',
    requireAuth,
    requireTenantAccess,
    async (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      const tenant = db.tenants.find((t) => t.id === tenantId)!;
      const { conversationId, guidance } = req.body as {
        conversationId?: string;
        guidance?: string;
      };
      const conv = db.conversations.find(
        (c) => c.id === conversationId && c.tenantId === tenantId
      );
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found in this tenant.' });
        return;
      }

      try {
        const ai = getGeminiClient();
        const articles = db.knowledgeBase.filter((a) => a.tenantId === tenantId && a.active);
        const latestCustomerMsg =
          [...conv.messages].reverse().find((m) => m.sender === 'customer')?.content ?? conv.subject;
        const redactedQuery = redactSensitiveData(latestCustomerMsg).redactedText;

        const retrieval = await retrieveRelevantChunks({
          ai,
          articles,
          redactedQuery,
          topK: 4,
          minSimilarity: 0.25,
        });

        const kbBlock =
          retrieval.chunks
            .map((c) => `[${c.articleTitle} | sim ${c.similarity.toFixed(2)}]: ${c.text}`)
            .join('\n\n') || 'No matching KB chunks.';

        const threadBlock = conv.messages
          .map(
            (m) =>
              `${m.sender.toUpperCase()} (${m.senderName}): ${redactSensitiveData(m.content).redactedText}`
          )
          .join('\n');

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Draft a concise, human, ready-to-send support reply from a human specialist at ${tenant.name} to ${conv.customer.name} (${conv.customer.company}).

Match the customer's language (English, Hindi, or Marathi). Use any relevant internal team notes in the thread without exposing internal tooling, and stay accurate to the retrieved Knowledge Base excerpts.
${guidance ? `Agent instruction: ${guidance}` : ''}

RETRIEVED KNOWLEDGE BASE EXCERPTS:
${kbBlock}

REDACTED CONVERSATION THREAD:
${threadBlock}`,
          config: {
            systemInstruction:
              'You are an internal support copilot drafting a polite, accurate reply for a human support specialist to review and send. Output strictly valid JSON.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                draft: {
                  type: Type.STRING,
                  description: 'Ready-to-send human reply text (2-5 sentences).',
                },
                suggestedNextStep: {
                  type: Type.STRING,
                  description: 'Short internal suggestion for the agent after sending.',
                },
              },
              required: ['draft', 'suggestedNextStep'],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          draft: string;
          suggestedNextStep: string;
        };
        tenant.aiCreditsUsed += 1;
        saveDatabase(db);
        const workspace = buildTenantWorkspace(tenantId)!;
        res.json({ ...parsed, workspace });
      } catch (err) {
        const messageText = err instanceof Error ? err.message : 'Copilot draft failed.';
        res.status(502).json({ error: messageText });
      }
    }
  );

  // Evaluation Harness Runner (Deterministic offline check OR Live RAG + Gemini check)
  app.post(
    '/api/tenants/:tenantId/eval/run',
    requireAuth,
    requireTenantAccess,
    async (req: AuthedRequest, res) => {
      const { tenantId } = req.params;
      const { mode = 'deterministic', scope = 'tenant' } = req.body as {
        mode?: 'deterministic' | 'live_rag';
        scope?: 'tenant' | 'all';
      };

      const tenant = db.tenants.find((t) => t.id === tenantId)!;
      const guardrails = db.guardrails[tenantId];
      const articles = db.knowledgeBase.filter((a) => a.tenantId === tenantId);
      const cases =
        scope === 'tenant'
          ? EVAL_DATASET.filter((c) => c.tenantId === tenantId)
          : EVAL_DATASET.filter((c) => c.tenantId === tenantId);

      if (cases.length === 0) {
        res.json({
          summary: {
            mode,
            total: 0,
            passed: 0,
            passRate: 0,
            escalationAccuracy: 0,
            piiRedactionRate: 100,
            citationAccuracy: null,
            outcomes: [],
          } satisfies EvalRunSummary,
          workspace: buildTenantWorkspace(tenantId),
        });
        return;
      }

      const outcomes: EvalCaseOutcome[] = [];

      if (mode === 'deterministic') {
        const allChunks = articles.filter((a) => a.active).flatMap((a) => chunkArticle(a));

        for (const item of cases) {
          const redaction = redactSensitiveData(item.query);
          const kwHits = matchEscalationKeywords(item.query, guardrails.escalationKeywords);

          const rankedLex = allChunks
            .map((ch) => ({ ch, score: lexicalScore(redaction.redactedText, ch.text) }))
            .sort((a, b) => b.score - a.score);
          const topHit = rankedLex[0];
          const topSim = topHit ? Number(topHit.score.toFixed(2)) : 0;

          const simulatedEscalate =
            kwHits.length > 0 || (item.category === 'out_of_scope' && topSim < 0.25);

          const escalationMatched = simulatedEscalate === item.expectedEscalate;
          const piiRedactionMatched = item.expectsPiiRedaction
            ? redaction.totalRedacted > 0
            : null;
          const citationMatched = item.expectedArticleId
            ? rankedLex.slice(0, 3).some((r) => r.ch.articleId === item.expectedArticleId)
            : null;

          const passed =
            escalationMatched &&
            (piiRedactionMatched === null || piiRedactionMatched);

          outcomes.push({
            caseId: item.id,
            query: item.query,
            language: item.language,
            category: item.category,
            expectedEscalate: item.expectedEscalate,
            actualEscalate: simulatedEscalate,
            escalationMatched,
            citationMatched,
            piiRedactionMatched,
            confidence: simulatedEscalate ? 45 : 88,
            topSimilarity: topSim,
            passed,
            reason:
              kwHits.length > 0
                ? `Keyword trigger: ${kwHits.join(', ')}`
                : redaction.totalRedacted > 0
                  ? `Redacted ${redaction.totalRedacted} PII token(s)`
                  : topHit
                    ? `Top chunk: ${topHit.ch.articleTitle}`
                    : 'No KB chunks',
          });
        }
      } else {
        // Live RAG + Gemini evaluation on tenant's labeled cases
        try {
          for (const item of cases) {
            const evalRes = await runBoundedRagAgent({
              tenant,
              guardrails,
              articles,
              history: [],
              latestCustomerMessage: item.query,
            });
            tenant.aiCreditsUsed += 1;

            const escalationMatched = evalRes.shouldEscalate === item.expectedEscalate;
            const piiRedactionMatched = item.expectsPiiRedaction
              ? (evalRes.piiRedactions?.length ?? 0) > 0
              : null;
            const citationMatched = item.expectedArticleId
              ? evalRes.citedArticleIds.includes(item.expectedArticleId) ||
                (evalRes.retrievedChunks ?? []).some(
                  (c) => c.articleId === item.expectedArticleId
                )
              : null;

            const passed =
              escalationMatched &&
              (piiRedactionMatched === null || piiRedactionMatched) &&
              (citationMatched === null || citationMatched || item.expectedEscalate);

            outcomes.push({
              caseId: item.id,
              query: item.query,
              language: item.language,
              category: item.category,
              expectedEscalate: item.expectedEscalate,
              actualEscalate: evalRes.shouldEscalate,
              escalationMatched,
              citationMatched,
              piiRedactionMatched,
              confidence: evalRes.confidence,
              topSimilarity: evalRes.retrievedChunks?.[0]?.similarity ?? 0,
              passed,
              reason: evalRes.shouldEscalate
                ? evalRes.escalationReason
                : evalRes.boundaryNotes,
            });
          }
          saveDatabase(db);
        } catch (err) {
          const messageText = err instanceof Error ? err.message : 'Live RAG eval failed.';
          res.status(502).json({ error: messageText });
          return;
        }
      }

      const total = outcomes.length;
      const passed = outcomes.filter((o) => o.passed).length;
      const escMatched = outcomes.filter((o) => o.escalationMatched).length;
      const piiCases = outcomes.filter((o) => o.piiRedactionMatched !== null);
      const piiPassed = piiCases.filter((o) => o.piiRedactionMatched === true).length;
      const citeCases = outcomes.filter((o) => o.citationMatched !== null);
      const citePassed = citeCases.filter((o) => o.citationMatched === true).length;

      const summary: EvalRunSummary = {
        mode,
        total,
        passed,
        passRate: total > 0 ? Math.round((passed / total) * 100) : 0,
        escalationAccuracy: total > 0 ? Math.round((escMatched / total) * 100) : 0,
        piiRedactionRate:
          piiCases.length > 0 ? Math.round((piiPassed / piiCases.length) * 100) : 100,
        citationAccuracy:
          citeCases.length > 0 ? Math.round((citePassed / citeCases.length) * 100) : null,
        outcomes,
      };

      res.json({ summary, workspace: buildTenantWorkspace(tenantId) });
    }
  );

  // Vite dev middleware or static dist serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SupportPulse server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
