import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { createSeedState } from './src/data/seedData.ts';
import type {
  AiEvaluationResult,
  Conversation,
  GuardrailConfig,
  KnowledgeArticle,
  Macro,
  Message,
  TeamMember,
  Tenant,
  WidgetConfig,
  WorkspaceState,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const STORE_PATH = path.resolve(__dirname, '.supportpulse-store.json');

function loadStore(): WorkspaceState {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as WorkspaceState;
      if (parsed && Array.isArray(parsed.tenants) && parsed.tenants.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to read store file, falling back to seed state:', err);
  }
  const initial = createSeedState();
  saveStore(initial);
  return initial;
}

function saveStore(state: WorkspaceState): void {
  try {
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error('Failed to persist workspace store:', err);
  }
}

let store: WorkspaceState = loadStore();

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

async function runBoundedAiAgent(params: {
  tenant: Tenant;
  guardrails: GuardrailConfig;
  articles: KnowledgeArticle[];
  history: Array<{ sender: string; content: string }>;
  latestCustomerMessage: string;
}): Promise<AiEvaluationResult> {
  const { tenant, guardrails, articles, history, latestCustomerMessage } = params;
  const activeArticles = articles.filter((a) => a.active);

  const lowerMsg = latestCustomerMessage.toLowerCase();
  const matchedKeywords = guardrails.escalationKeywords.filter(
    (kw) => kw.trim().length > 0 && lowerMsg.includes(kw.trim().toLowerCase())
  );

  const kbContext =
    activeArticles.length > 0
      ? activeArticles
          .map(
            (doc) =>
              `[ARTICLE_ID: ${doc.id}]\nTitle: ${doc.title}\nCategory: ${doc.category}\nContent: ${doc.content}`
          )
          .join('\n\n---\n\n')
      : 'NO ACTIVE KNOWLEDGE BASE ARTICLES AVAILABLE.';

  const conversationTranscript = history
    .slice(-10)
    .map((m) => `${m.sender.toUpperCase()}: ${m.content}`)
    .join('\n');

  const strictnessDirective =
    guardrails.strictness === 'strict_kb_only'
      ? 'STRICT BOUNDARY: Answer ONLY using facts explicitly stated in the Knowledge Base below. If the answer is missing, partial, or asks for an account action/exception not covered by the KB, set shouldEscalate=true, assign a low confidence (< 60), and politely explain what you know vs why you are escalating to a human specialist.'
      : guardrails.strictness === 'balanced_citations'
        ? 'BALANCED BOUNDARY: Base factual product and policy statements strictly on the Knowledge Base and cite ARTICLE_IDs. If uncertain or outside documentation, set shouldEscalate=true.'
        : 'ASSISTIVE MODE: Use the Knowledge Base as primary truth, offer helpful troubleshooting guidance, and escalate if policy or account-specific action is needed.';

  const toneDirective =
    guardrails.tone === 'warm_empathetic'
      ? 'Tone: Warm, empathetic, calm, and clear (2-4 sentences).'
      : guardrails.tone === 'technical_direct'
        ? 'Tone: Technical, precise, and direct with exact field/header names when relevant (2-4 sentences).'
        : 'Tone: Professional, concise, and helpful (2-4 sentences).';

  const systemInstruction = `You are "${guardrails.agentName}", the bounded AI customer support agent for ${tenant.name} (${tenant.industry}).

${strictnessDirective}
${toneDirective}

PROHIBITED TOPICS & HARD RULES:
${guardrails.prohibitedTopics.map((r, i) => `${i + 1}. ${r}`).join('\n') || 'None specified.'}

AUTOMATIC ESCALATION KEYWORDS CONFIGURED BY TENANT:
${guardrails.escalationKeywords.join(', ') || 'None'}
${matchedKeywords.length > 0 ? `ALERT: The customer message matched tenant escalation trigger(s): ${matchedKeywords.join(', ')}. You MUST set shouldEscalate=true, acknowledge the issue empathetically, mention any relevant policy from the KB without making unauthorized promises, and explain that a human specialist is taking over.` : ''}

ESCALATION THRESHOLD: ${guardrails.confidenceThreshold}%
If your confidence that the Knowledge Base completely and safely answers the customer's request is below ${guardrails.confidenceThreshold}%, or if the customer asks for a human or shows strong frustration (autoEscalateOnFrustration=${guardrails.autoEscalateOnFrustration}), set shouldEscalate=true.

TENANT KNOWLEDGE BASE:
${kbContext}

Return strictly valid JSON conforming to the response schema. Only include IDs in citedArticleIds that literally appear as [ARTICLE_ID: ...] above.`;

  const ai = getGeminiClient();
  const prompt = `Conversation so far:
${conversationTranscript || '(New conversation)'}

Latest customer message:
${latestCustomerMessage}

Evaluate against the Knowledge Base and guardrails, then produce the structured JSON decision.`;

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
          reply: {
            type: Type.STRING,
            description: 'The reply shown directly to the customer.',
          },
          confidence: {
            type: Type.INTEGER,
            description: 'Calibrated confidence score 0-100 based strictly on Knowledge Base coverage.',
          },
          shouldEscalate: {
            type: Type.BOOLEAN,
            description: 'True if the conversation should be handed off to a human support agent.',
          },
          escalationReason: {
            type: Type.STRING,
            description: 'Short, concrete reason for escalation, or empty string if not escalating.',
          },
          citedArticleIds: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Exact ARTICLE_IDs from the tenant Knowledge Base used to answer.',
          },
          detectedIntent: {
            type: Type.STRING,
            description: 'Short snake_case topic/intent label (e.g. webhook_verification, billing_refund).',
          },
          sentiment: {
            type: Type.STRING,
            description: 'One of: positive, neutral, frustrated, urgent.',
          },
          boundaryNotes: {
            type: Type.STRING,
            description: 'Internal one-sentence explanation of how guardrails were evaluated.',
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

  const rawText = (response.text ?? '').trim();
  const parsed = JSON.parse(rawText) as AiEvaluationResult;

  const validArticleIds = new Set(activeArticles.map((a) => a.id));
  const citedArticleIds = (parsed.citedArticleIds ?? []).filter((id) => validArticleIds.has(id));
  const confidence = Math.max(0, Math.min(100, Math.round(Number(parsed.confidence) || 0)));

  const sentimentAllowed = ['positive', 'neutral', 'frustrated', 'urgent'] as const;
  const sentiment = sentimentAllowed.includes(parsed.sentiment as (typeof sentimentAllowed)[number])
    ? parsed.sentiment
    : 'neutral';

  let shouldEscalate = Boolean(parsed.shouldEscalate);
  let escalationReason = (parsed.escalationReason ?? '').trim();

  if (matchedKeywords.length > 0 && !shouldEscalate) {
    shouldEscalate = true;
    escalationReason = `Escalation trigger matched: "${matchedKeywords.join(', ')}"`;
  }
  if (guardrails.autoEscalateOnLowConfidence && confidence < guardrails.confidenceThreshold && !shouldEscalate) {
    shouldEscalate = true;
    escalationReason = `Confidence ${confidence}% fell below tenant threshold (${guardrails.confidenceThreshold}%).`;
  }
  if (
    guardrails.autoEscalateOnFrustration &&
    (sentiment === 'frustrated' || sentiment === 'urgent') &&
    !shouldEscalate &&
    confidence < 90
  ) {
    shouldEscalate = true;
    escalationReason = `Customer sentiment detected as ${sentiment}; routed for human review.`;
  }

  return {
    reply: parsed.reply?.trim() || guardrails.handoffMessage,
    confidence,
    shouldEscalate,
    escalationReason: shouldEscalate
      ? escalationReason || 'Guardrail policy required human specialist review.'
      : '',
    citedArticleIds,
    detectedIntent: (parsed.detectedIntent || 'general_inquiry').slice(0, 48),
    sentiment,
    boundaryNotes:
      parsed.boundaryNotes?.trim() ||
      (shouldEscalate ? 'Boundary triggered escalation to human queue.' : 'Grounded within KB limits.'),
  };
}

function pickAssignee(tenantId: string): TeamMember | undefined {
  const members = store.teamMembers.filter((m) => m.tenantId === tenantId);
  const online = members
    .filter((m) => m.availability === 'online')
    .sort((a, b) => a.activeTickets - b.activeTickets);
  if (online.length > 0) return online[0];
  return members[0];
}

function addAudit(
  tenantId: string,
  type: WorkspaceState['auditEvents'][number]['type'],
  summary: string,
  actor: string
): void {
  store.auditEvents.unshift({
    id: makeId('aud'),
    tenantId,
    type,
    summary,
    actor,
    timestamp: new Date().toISOString(),
  });
  if (store.auditEvents.length > 100) {
    store.auditEvents = store.auditEvents.slice(0, 100);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Full state snapshot
  app.get('/api/state', (_req, res) => {
    res.json(store);
  });

  // Create new tenant workspace
  app.post('/api/tenants', (req, res) => {
    const { name, domain, industry, plan } = req.body as {
      name?: string;
      domain?: string;
      industry?: string;
      plan?: Tenant['plan'];
    };
    const cleanName = (name ?? '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Organization name is required.' });
      return;
    }
    const slug = cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'workspace';
    const tenantId = makeId('tnt');
    const tenant: Tenant = {
      id: tenantId,
      name: cleanName,
      slug,
      domain: (domain ?? '').trim() || `docs.${slug}.io`,
      industry: (industry ?? '').trim() || 'SaaS Platform',
      plan: plan ?? 'Growth',
      publicKey: `sp_live_${slug.slice(0, 8)}_${Math.random().toString(16).slice(2, 10)}`,
      aiCreditsUsed: 0,
      aiCreditsLimit: plan === 'Enterprise' ? 10000 : plan === 'Starter' ? 1000 : 5000,
      createdAt: new Date().toISOString(),
    };

    store.tenants.push(tenant);
    store.teamMembers.push({
      id: makeId('mem'),
      tenantId,
      name: 'Claire Lindholm',
      email: `support@${slug}.io`,
      role: 'Owner',
      availability: 'online',
      avatarUrl: '/src/assets/images/avatar_agent_claire_1796661414663.jpg',
      activeTickets: 0,
    });
    store.knowledgeBase.push({
      id: makeId('kb'),
      tenantId,
      title: `${cleanName} Getting Started & Support Hours`,
      category: 'Getting Started',
      sourceUrl: `https://${tenant.domain}/getting-started`,
      active: true,
      citationCount: 0,
      updatedAt: new Date().toISOString(),
      content: `${cleanName} provides 24/7 automated documentation support and live human specialist coverage Monday through Friday, 08:00–20:00 UTC. Billing adjustments, account cancellations, and security incidents are always escalated directly to a human specialist.`,
    });
    store.guardrails[tenantId] = {
      tenantId,
      agentName: `${cleanName} AI`,
      strictness: 'strict_kb_only',
      tone: 'professional_concise',
      confidenceThreshold: 78,
      autoEscalateOnLowConfidence: true,
      autoEscalateOnFrustration: true,
      escalationKeywords: ['refund', 'cancel', 'security', 'human', 'billing dispute'],
      prohibitedTopics: [
        'Never speculate about features or pricing not explicitly listed in the Knowledge Base',
        'Never authorize billing refunds or account deletions directly',
      ],
      handoffMessage: `I have routed your conversation to a ${cleanName} specialist along with your message history.`,
      maxAiTurnsBeforeCheck: 5,
    };
    store.widgetConfigs[tenantId] = {
      tenantId,
      brandColor: '#2563EB',
      launcherLabel: `Ask ${cleanName}`,
      greetingTitle: `Welcome to ${cleanName} Support`,
      greetingSubtitle:
        'Ask a question grounded in our official documentation, or escalate to a live specialist anytime.',
      placeholder: 'Ask a question...',
      suggestedPrompts: [
        `What are ${cleanName}'s support hours?`,
        'I need help with a billing refund',
      ],
      showAiDisclosure: true,
      showCitationsToCustomer: true,
      position: 'bottom-right',
    };
    store.macros.push({
      id: makeId('mac'),
      tenantId,
      shortcut: '/welcome',
      title: 'Human Specialist Intro',
      category: 'General',
      body: `Hi there — thanks for waiting! I have reviewed the AI transcript and am looking into your account now.`,
    });

    addAudit(tenantId, 'role_changed', `Provisioned isolated tenant workspace "${cleanName}"`, 'System');
    saveStore(store);
    res.status(201).json({ tenant, state: store });
  });

  // Knowledge Base CRUD
  app.post('/api/tenants/:tenantId/kb', (req, res) => {
    const { tenantId } = req.params;
    const { title, category, content, sourceUrl, active } = req.body as Partial<KnowledgeArticle>;
    if (!title?.trim() || !content?.trim()) {
      res.status(400).json({ error: 'Article title and content are required.' });
      return;
    }
    const article: KnowledgeArticle = {
      id: makeId('kb'),
      tenantId,
      title: title.trim(),
      category: (category ?? 'General').trim() || 'General',
      content: content.trim(),
      sourceUrl: sourceUrl?.trim() || undefined,
      active: active ?? true,
      citationCount: 0,
      updatedAt: new Date().toISOString(),
    };
    store.knowledgeBase.unshift(article);
    addAudit(tenantId, 'kb_updated', `Added KB article "${article.title}"`, 'Workspace Admin');
    saveStore(store);
    res.status(201).json({ article, state: store });
  });

  app.put('/api/tenants/:tenantId/kb/:articleId', (req, res) => {
    const { tenantId, articleId } = req.params;
    const idx = store.knowledgeBase.findIndex(
      (a) => a.id === articleId && a.tenantId === tenantId
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Knowledge article not found.' });
      return;
    }
    const patch = req.body as Partial<KnowledgeArticle>;
    const current = store.knowledgeBase[idx];
    const updated: KnowledgeArticle = {
      ...current,
      title: patch.title !== undefined ? patch.title.trim() : current.title,
      category: patch.category !== undefined ? patch.category.trim() : current.category,
      content: patch.content !== undefined ? patch.content.trim() : current.content,
      sourceUrl: patch.sourceUrl !== undefined ? patch.sourceUrl.trim() || undefined : current.sourceUrl,
      active: patch.active !== undefined ? Boolean(patch.active) : current.active,
      updatedAt: new Date().toISOString(),
    };
    store.knowledgeBase[idx] = updated;
    addAudit(tenantId, 'kb_updated', `Updated KB article "${updated.title}"`, 'Workspace Admin');
    saveStore(store);
    res.json({ article: updated, state: store });
  });

  app.delete('/api/tenants/:tenantId/kb/:articleId', (req, res) => {
    const { tenantId, articleId } = req.params;
    const target = store.knowledgeBase.find((a) => a.id === articleId && a.tenantId === tenantId);
    if (!target) {
      res.status(404).json({ error: 'Knowledge article not found.' });
      return;
    }
    store.knowledgeBase = store.knowledgeBase.filter((a) => a.id !== articleId);
    addAudit(tenantId, 'kb_updated', `Removed KB article "${target.title}"`, 'Workspace Admin');
    saveStore(store);
    res.json({ state: store });
  });

  // Guardrails config
  app.put('/api/tenants/:tenantId/guardrails', (req, res) => {
    const { tenantId } = req.params;
    const existing = store.guardrails[tenantId];
    if (!existing) {
      res.status(404).json({ error: 'Tenant guardrails not found.' });
      return;
    }
    const patch = req.body as Partial<GuardrailConfig>;
    store.guardrails[tenantId] = {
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
      `Updated AI guardrails (${store.guardrails[tenantId].strictness}, threshold ${store.guardrails[tenantId].confidenceThreshold}%)`,
      'Workspace Admin'
    );
    saveStore(store);
    res.json({ guardrails: store.guardrails[tenantId], state: store });
  });

  // Widget config
  app.put('/api/tenants/:tenantId/widget', (req, res) => {
    const { tenantId } = req.params;
    const existing = store.widgetConfigs[tenantId];
    if (!existing) {
      res.status(404).json({ error: 'Widget config not found.' });
      return;
    }
    const patch = req.body as Partial<WidgetConfig>;
    store.widgetConfigs[tenantId] = {
      ...existing,
      ...patch,
      tenantId,
    };
    saveStore(store);
    res.json({ widgetConfig: store.widgetConfigs[tenantId], state: store });
  });

  // Team RBAC
  app.post('/api/tenants/:tenantId/team', (req, res) => {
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
    store.teamMembers.push(member);
    addAudit(tenantId, 'role_changed', `Invited ${member.name} as ${member.role}`, 'Workspace Owner');
    saveStore(store);
    res.status(201).json({ member, state: store });
  });

  app.patch('/api/tenants/:tenantId/team/:memberId', (req, res) => {
    const { tenantId, memberId } = req.params;
    const idx = store.teamMembers.findIndex(
      (m) => m.id === memberId && m.tenantId === tenantId
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Team member not found.' });
      return;
    }
    const patch = req.body as Partial<TeamMember>;
    const prev = store.teamMembers[idx];
    store.teamMembers[idx] = {
      ...prev,
      role: patch.role ?? prev.role,
      availability: patch.availability ?? prev.availability,
    };
    if (patch.role && patch.role !== prev.role) {
      addAudit(
        tenantId,
        'role_changed',
        `Changed ${prev.name}'s RBAC role from ${prev.role} to ${patch.role}`,
        'Workspace Owner'
      );
    }
    saveStore(store);
    res.json({ member: store.teamMembers[idx], state: store });
  });

  app.delete('/api/tenants/:tenantId/team/:memberId', (req, res) => {
    const { tenantId, memberId } = req.params;
    const members = store.teamMembers.filter((m) => m.tenantId === tenantId);
    if (members.length <= 1) {
      res.status(400).json({ error: 'A tenant workspace must have at least one team member.' });
      return;
    }
    store.teamMembers = store.teamMembers.filter(
      (m) => !(m.id === memberId && m.tenantId === tenantId)
    );
    saveStore(store);
    res.json({ state: store });
  });

  // Macros CRUD
  app.post('/api/tenants/:tenantId/macros', (req, res) => {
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
    store.macros.unshift(macro);
    saveStore(store);
    res.status(201).json({ macro, state: store });
  });

  app.delete('/api/tenants/:tenantId/macros/:macroId', (req, res) => {
    const { tenantId, macroId } = req.params;
    store.macros = store.macros.filter((m) => !(m.id === macroId && m.tenantId === tenantId));
    saveStore(store);
    res.json({ state: store });
  });

  // Start a new conversation (e.g. from Live Widget Simulator)
  app.post('/api/tenants/:tenantId/conversations', async (req, res) => {
    const { tenantId } = req.params;
    const tenant = store.tenants.find((t) => t.id === tenantId);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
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

    const customerMsg: Message = {
      id: makeId('msg'),
      conversationId: convId,
      sender: 'customer',
      senderName: cName,
      content: text,
      timestamp: now,
      sentiment: 'neutral',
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

    store.conversations.unshift(conversation);

    try {
      const guardrails = store.guardrails[tenantId];
      const articles = store.knowledgeBase.filter((a) => a.tenantId === tenantId);
      const aiResult = await runBoundedAiAgent({
        tenant,
        guardrails,
        articles,
        history: [],
        latestCustomerMessage: text,
      });

      tenant.aiCreditsUsed += 1;

      // Increment KB citations
      for (const id of aiResult.citedArticleIds) {
        const doc = store.knowledgeBase.find((k) => k.id === id);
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

      saveStore(store);
      res.status(201).json({ conversation, aiEvaluation: aiResult, state: store });
    } catch (err) {
      saveStore(store);
      const messageText = err instanceof Error ? err.message : 'AI agent evaluation failed.';
      res.status(502).json({
        error: `Conversation created, but Gemini AI evaluation failed: ${messageText}`,
        conversation,
        state: store,
      });
    }
  });

  // Append message to existing conversation
  app.post('/api/tenants/:tenantId/conversations/:conversationId/messages', async (req, res) => {
    const { tenantId, conversationId } = req.params;
    const tenant = store.tenants.find((t) => t.id === tenantId);
    const conv = store.conversations.find(
      (c) => c.id === conversationId && c.tenantId === tenantId
    );
    if (!tenant || !conv) {
      res.status(404).json({ error: 'Conversation not found.' });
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
    const newMsg: Message = {
      id: makeId('msg'),
      conversationId,
      sender,
      senderName: senderName?.trim() || (sender === 'customer' ? conv.customer.name : 'Support Agent'),
      senderAvatar,
      content: text,
      timestamp: now,
    };

    conv.messages.push(newMsg);
    conv.updatedAt = now;

    if (sender === 'agent') {
      conv.unreadCount = 0;
      if (conv.status === 'needs_human' || conv.status === 'ai_handling') {
        conv.status = 'human_handling';
      }
      saveStore(store);
      res.json({ conversation: conv, state: store });
      return;
    }

    if (sender === 'internal_note') {
      saveStore(store);
      res.json({ conversation: conv, state: store });
      return;
    }

    // Customer message
    conv.unreadCount += 1;

    if (conv.status !== 'ai_handling') {
      // Already handled by a human or waiting for human — do not let AI interrupt
      if (conv.status === 'resolved') {
        conv.status = 'needs_human';
      }
      saveStore(store);
      res.json({ conversation: conv, state: store });
      return;
    }

    // Run Bounded AI Agent
    try {
      const guardrails = store.guardrails[tenantId];
      const articles = store.knowledgeBase.filter((a) => a.tenantId === tenantId);
      const history = conv.messages
        .filter((m) => m.sender === 'customer' || m.sender === 'ai' || m.sender === 'agent')
        .slice(0, -1)
        .map((m) => ({ sender: m.sender, content: m.content }));

      const aiResult = await runBoundedAiAgent({
        tenant,
        guardrails,
        articles,
        history,
        latestCustomerMessage: text,
      });

      tenant.aiCreditsUsed += 1;
      for (const id of aiResult.citedArticleIds) {
        const doc = store.knowledgeBase.find((k) => k.id === id);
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

      saveStore(store);
      res.json({ conversation: conv, aiEvaluation: aiResult, state: store });
    } catch (err) {
      saveStore(store);
      const messageText = err instanceof Error ? err.message : 'Gemini AI call failed.';
      res.status(502).json({
        error: `Customer message saved, but AI evaluation failed: ${messageText}`,
        conversation: conv,
        state: store,
      });
    }
  });

  // Update conversation metadata (status, assignee, priority, read)
  app.patch('/api/tenants/:tenantId/conversations/:conversationId', (req, res) => {
    const { tenantId, conversationId } = req.params;
    const conv = store.conversations.find(
      (c) => c.id === conversationId && c.tenantId === tenantId
    );
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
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
        const labelMap: Record<Conversation['status'], string> = {
          ai_handling: 'Returned conversation to Bounded AI Agent.',
          needs_human: 'Flagged conversation for human review.',
          human_handling: `${patch.actorName || 'Human specialist'} took over the conversation from AI.`,
          resolved: `Conversation marked resolved by ${patch.actorName || 'Support Agent'}.`,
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
            patch.actorName || 'Support Agent'
          );
        }
      }
    }
    if (patch.priority !== undefined) conv.priority = patch.priority;
    if (patch.assigneeId !== undefined) conv.assigneeId = patch.assigneeId;
    if (patch.unreadCount !== undefined) conv.unreadCount = patch.unreadCount;
    conv.updatedAt = new Date().toISOString();

    saveStore(store);
    res.json({ conversation: conv, state: store });
  });

  // AI Guardrail Sandbox Tester (does not create a conversation)
  app.post('/api/tenants/:tenantId/ai/sandbox', async (req, res) => {
    const { tenantId } = req.params;
    const tenant = store.tenants.find((t) => t.id === tenantId);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    const { query } = req.body as { query?: string };
    if (!query?.trim()) {
      res.status(400).json({ error: 'Test query is required.' });
      return;
    }

    try {
      const guardrails = store.guardrails[tenantId];
      const articles = store.knowledgeBase.filter((a) => a.tenantId === tenantId);
      const evaluation = await runBoundedAiAgent({
        tenant,
        guardrails,
        articles,
        history: [],
        latestCustomerMessage: query.trim(),
      });
      tenant.aiCreditsUsed += 1;
      saveStore(store);
      res.json({ evaluation, state: store });
    } catch (err) {
      const messageText = err instanceof Error ? err.message : 'Gemini sandbox evaluation failed.';
      res.status(502).json({ error: messageText });
    }
  });

  // AI Copilot Draft for Human Agents
  app.post('/api/tenants/:tenantId/ai/copilot-draft', async (req, res) => {
    const { tenantId } = req.params;
    const tenant = store.tenants.find((t) => t.id === tenantId);
    const { conversationId, guidance } = req.body as {
      conversationId?: string;
      guidance?: string;
    };
    const conv = store.conversations.find(
      (c) => c.id === conversationId && c.tenantId === tenantId
    );
    if (!tenant || !conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    try {
      const ai = getGeminiClient();
      const articles = store.knowledgeBase.filter((a) => a.tenantId === tenantId && a.active);
      const kbBlock = articles
        .map((a) => `[${a.title}]: ${a.content}`)
        .join('\n\n');
      const threadBlock = conv.messages
        .map((m) => `${m.sender.toUpperCase()} (${m.senderName}): ${m.content}`)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Draft a concise, human, ready-to-send support reply from a human specialist at ${tenant.name} to ${conv.customer.name} (${conv.customer.company}).

Use any relevant internal team notes in the thread (without revealing internal note mechanics) and stay accurate to the Knowledge Base below.
${guidance ? `Agent instruction: ${guidance}` : ''}

KNOWLEDGE BASE:
${kbBlock}

CONVERSATION THREAD (including internal notes):
${threadBlock}`,
        config: {
          systemInstruction:
            'You are an internal support copilot drafting a polite, clear, high-trust reply for a human support specialist to review and send. Output strictly valid JSON.',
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
      saveStore(store);
      res.json({ ...parsed, state: store });
    } catch (err) {
      const messageText = err instanceof Error ? err.message : 'Copilot draft failed.';
      res.status(502).json({ error: messageText });
    }
  });

  // Reset demo data
  app.post('/api/reset', (_req, res) => {
    store = createSeedState();
    saveStore(store);
    res.json(store);
  });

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
