import { ThinkingLevel, Type, type GoogleGenAI } from '@google/genai';
import type { AiEvaluationResult, GuardrailConfig, KnowledgeArticle, Tenant } from '../types.ts';
import { redactSensitiveData } from './piiRedactor.ts';
import { enforceGuardrails, matchEscalationKeywords, type RawModelDecision } from './guardrailsEngine.ts';
import { retrieveRelevantChunks } from './rag.ts';

export async function runRagAgent(params: {
  ai: GoogleGenAI;
  model: string;
  onRedaction?: (summary: string) => void;
  tenant: Tenant;
  guardrails: GuardrailConfig;
  articles: KnowledgeArticle[];
  history: Array<{ sender: string; content: string }>;
  latestCustomerMessage: string;
}): Promise<AiEvaluationResult> {
  const { ai, model, tenant, guardrails, articles, history, latestCustomerMessage } = params;

  const queryRedaction = redactSensitiveData(latestCustomerMessage);
  const redactedHistory = history.slice(-10).map((m) => {
    const r = redactSensitiveData(m.content);
    return { sender: m.sender, content: r.redactedText };
  });

  if (queryRedaction.totalRedacted > 0) {
    const summaryTypes = queryRedaction.redactions
      .map((r) => `${r.count} ${r.type}`)
      .join(', ');
    params.onRedaction?.(
      `Redacted ${queryRedaction.totalRedacted} sensitive item(s) (${summaryTypes}) before LLM inference`
    );
  }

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
If the customer's request falls under any rule above, set shouldEscalate=true.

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
    model,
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
