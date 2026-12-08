import { describe, expect, it } from 'vitest';
import {
  enforceGuardrails,
  filterValidCitations,
  matchEscalationKeywords,
} from '../src/server/guardrailsEngine';
import type { GuardrailConfig } from '../src/types';

const baseGuardrails: GuardrailConfig = {
  tenantId: 'tnt_acme',
  agentName: 'SupportPulse AI',
  strictness: 'strict_kb_only',
  tone: 'professional_concise',
  replyLanguage: 'auto',
  confidenceThreshold: 78,
  autoEscalateOnLowConfidence: true,
  autoEscalateOnFrustration: true,
  escalationKeywords: ['refund', 'billing dispute', 'रिफंड', 'परतावा'],
  prohibitedTopics: ['Never process refunds directly'],
  handoffMessage: 'Routed to a human specialist.',
  maxAiTurnsBeforeCheck: 5,
};

describe('guardrailsEngine', () => {
  it('forces escalation when keyword matches even if the model returned shouldEscalate=false', () => {
    const result = enforceGuardrails({
      raw: {
        reply: 'Here is our policy.',
        confidence: 95,
        shouldEscalate: false,
        escalationReason: '',
        citedArticleIds: ['kb_acme_4'],
        detectedIntent: 'billing',
        sentiment: 'neutral',
      },
      guardrails: baseGuardrails,
      customerMessage: 'Please issue a refund for our annual invoice.',
      validArticleIds: new Set(['kb_acme_4']),
      retrievedChunkCount: 2,
    });

    expect(result.shouldEscalate).toBe(true);
    expect(result.escalationReason).toContain('refund');
  });

  it('sends only the handoff message when escalating', () => {
    const result = enforceGuardrails({
      raw: { reply: 'Sure, your refund is approved.', confidence: 95, shouldEscalate: false },
      guardrails: baseGuardrails,
      customerMessage: 'I want a refund.',
      validArticleIds: new Set<string>(),
      retrievedChunkCount: 1,
    });

    expect(result.reply).toBe(baseGuardrails.handoffMessage);
  });

  it('matches Hindi and Marathi escalation keywords case-insensitively', () => {
    expect(
      matchEscalationKeywords('कृपया मेरा रिफंड चेक करें', baseGuardrails.escalationKeywords)
    ).toEqual(['रिफंड']);
    expect(
      matchEscalationKeywords('मला परतावा हवा आहे', baseGuardrails.escalationKeywords)
    ).toEqual(['परतावा']);
  });

  it('forces escalation when confidence is below tenant threshold', () => {
    const result = enforceGuardrails({
      raw: {
        reply: 'I think it might be supported.',
        confidence: 62,
        shouldEscalate: false,
        citedArticleIds: ['kb_acme_1'],
        sentiment: 'neutral',
      },
      guardrails: baseGuardrails,
      customerMessage: 'Can we run custom burst limits?',
      validArticleIds: new Set(['kb_acme_1']),
      retrievedChunkCount: 1,
    });

    expect(result.shouldEscalate).toBe(true);
    expect(result.escalationReason).toContain('62%');
    expect(result.escalationReason).toContain('78%');
  });

  it('forces escalation under strict_kb_only when zero RAG chunks were retrieved', () => {
    const result = enforceGuardrails({
      raw: {
        reply: 'Maybe next quarter.',
        confidence: 90,
        shouldEscalate: false,
        citedArticleIds: [],
        sentiment: 'neutral',
      },
      guardrails: baseGuardrails,
      customerMessage: 'When does your Rust SDK launch?',
      validArticleIds: new Set(['kb_acme_1']),
      retrievedChunkCount: 0,
    });

    expect(result.shouldEscalate).toBe(true);
    expect(result.escalationReason).toContain('strict_kb_only');
  });

  it('never loosens an escalation requested by the AI model', () => {
    const result = enforceGuardrails({
      raw: {
        reply: 'Passing you to a specialist.',
        confidence: 94,
        shouldEscalate: true,
        escalationReason: 'Model detected account-specific exception.',
        citedArticleIds: ['kb_acme_1'],
        sentiment: 'neutral',
      },
      guardrails: baseGuardrails,
      customerMessage: 'Can you waive our overage fee?',
      validArticleIds: new Set(['kb_acme_1']),
      retrievedChunkCount: 2,
    });

    expect(result.shouldEscalate).toBe(true);
    expect(result.escalationReason).toBe('Model detected account-specific exception.');
  });

  it('strips hallucinated and cross-tenant citations', () => {
    const valid = filterValidCitations(
      ['kb_acme_1', 'kb_hallucinated_99', 'kb_nordic_1', 'kb_acme_1'],
      new Set(['kb_acme_1', 'kb_acme_2'])
    );
    expect(valid).toEqual(['kb_acme_1']);
  });

  it('escalates frustrated customers when confidence is below 92', () => {
    const result = enforceGuardrails({
      raw: {
        reply: 'Let me help.',
        confidence: 84,
        shouldEscalate: false,
        citedArticleIds: ['kb_acme_2'],
        sentiment: 'frustrated',
      },
      guardrails: baseGuardrails,
      customerMessage: 'This webhook signature error has blocked us all day!',
      validArticleIds: new Set(['kb_acme_2']),
      retrievedChunkCount: 2,
    });

    expect(result.shouldEscalate).toBe(true);
    expect(result.escalationReason).toContain('frustrated');
  });
});
