import type { AiEvaluationResult, GuardrailConfig, SentimentLevel } from '../types.ts';

export interface RawModelDecision {
  reply?: string;
  confidence?: number;
  shouldEscalate?: boolean;
  escalationReason?: string;
  citedArticleIds?: string[];
  detectedIntent?: string;
  sentiment?: string;
  boundaryNotes?: string;
}

export interface GuardrailEnforcementInput {
  raw: RawModelDecision;
  guardrails: GuardrailConfig;
  customerMessage: string;
  validArticleIds: Set<string>;
  retrievedChunkCount: number;
  redactionSummary?: string;
}

const ALLOWED_SENTIMENTS: readonly SentimentLevel[] = [
  'positive',
  'neutral',
  'frustrated',
  'urgent',
];

/**
 * Checks whether a customer message contains any configured escalation trigger keywords.
 * Supports multi-word phrases and case-insensitive matching (including Hindi/Marathi terms).
 */
export function matchEscalationKeywords(message: string, keywords: string[]): string[] {
  const normalized = message.toLowerCase();
  const matches: string[] = [];
  for (const rawKw of keywords) {
    const kw = rawKw.trim();
    if (!kw) continue;
    if (normalized.includes(kw.toLowerCase())) {
      matches.push(kw);
    }
  }
  return matches;
}

/**
 * Filters model-returned article citations strictly against verified active article IDs
 * belonging to the current tenant so hallucinated or cross-tenant citations are impossible.
 */
export function filterValidCitations(
  citedIds: string[] | undefined,
  validArticleIds: Set<string>
): string[] {
  if (!Array.isArray(citedIds)) return [];
  const seen = new Set<string>();
  const valid: string[] = [];
  for (const id of citedIds) {
    if (typeof id === 'string' && validArticleIds.has(id) && !seen.has(id)) {
      seen.add(id);
      valid.push(id);
    }
  }
  return valid;
}

/**
 * Deterministic post-model guardrail enforcement.
 * Code is NEVER looser than the AI: if the AI says shouldEscalate=true, it stays true;
 * if any deterministic rule triggers (keyword match, low confidence, no KB chunks in strict mode,
 * or frustrated/urgent sentiment), code overrides shouldEscalate to true.
 */
export function enforceGuardrails(input: GuardrailEnforcementInput): AiEvaluationResult {
  const { raw, guardrails, customerMessage, validArticleIds, retrievedChunkCount } = input;

  const citedArticleIds = filterValidCitations(raw.citedArticleIds, validArticleIds);
  const confidence = Math.max(0, Math.min(100, Math.round(Number(raw.confidence) || 0)));

  const sentiment: SentimentLevel = ALLOWED_SENTIMENTS.includes(raw.sentiment as SentimentLevel)
    ? (raw.sentiment as SentimentLevel)
    : 'neutral';

  const matchedKeywords = matchEscalationKeywords(customerMessage, guardrails.escalationKeywords);

  let shouldEscalate = Boolean(raw.shouldEscalate);
  const reasons: string[] = [];
  if (shouldEscalate && raw.escalationReason?.trim()) {
    reasons.push(raw.escalationReason.trim());
  }

  if (matchedKeywords.length > 0) {
    shouldEscalate = true;
    reasons.push(`Escalation trigger matched: "${matchedKeywords.join(', ')}"`);
  }

  if (guardrails.strictness === 'strict_kb_only' && retrievedChunkCount === 0) {
    shouldEscalate = true;
    reasons.push('No relevant Knowledge Base chunks retrieved under strict_kb_only policy.');
  }

  if (guardrails.autoEscalateOnLowConfidence && confidence < guardrails.confidenceThreshold) {
    shouldEscalate = true;
    reasons.push(
      `Confidence ${confidence}% fell below tenant threshold (${guardrails.confidenceThreshold}%).`
    );
  }

  if (
    guardrails.autoEscalateOnFrustration &&
    (sentiment === 'frustrated' || sentiment === 'urgent') &&
    confidence < 92
  ) {
    shouldEscalate = true;
    reasons.push(`Customer sentiment detected as ${sentiment}; routed for human review.`);
  }

  const escalationReason = shouldEscalate
    ? reasons[0] || 'Guardrail policy required human specialist review.'
    : '';

  const baseBoundaryNotes =
    raw.boundaryNotes?.trim() ||
    (shouldEscalate
      ? 'Deterministic guardrail triggered human escalation.'
      : 'Grounded strictly in retrieved tenant Knowledge Base chunks.');

  const boundaryNotes = input.redactionSummary
    ? `${baseBoundaryNotes} ${input.redactionSummary}`
    : baseBoundaryNotes;

  return {
    reply: shouldEscalate
      ? guardrails.handoffMessage
      : raw.reply?.trim() || guardrails.handoffMessage,
    confidence,
    shouldEscalate,
    escalationReason,
    citedArticleIds,
    detectedIntent: (raw.detectedIntent || 'general_inquiry').slice(0, 48),
    sentiment,
    boundaryNotes,
  };
}
