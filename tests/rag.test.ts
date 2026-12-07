import { describe, expect, it } from 'vitest';
import {
  chunkArticle,
  cosineSimilarity,
  rankChunksByEmbedding,
} from '../src/server/rag';
import type { KnowledgeArticle } from '../src/types';

describe('rag chunking and cosine ranking', () => {
  it('chunks long articles into overlapping sentence-aligned segments', () => {
    const article: KnowledgeArticle = {
      id: 'kb_test_1',
      tenantId: 'tnt_acme',
      title: 'Rate Limits Guide',
      category: 'API',
      active: true,
      citationCount: 0,
      updatedAt: new Date().toISOString(),
      content:
        'Starter plans include 120 requests per minute. Pro plans include 1,200 requests per minute with burst up to 2,000. Enterprise plans start at 10,000 requests per minute and support custom pools. When exceeded, the gateway returns HTTP 429 with Retry-After headers. Always apply exponential backoff with jitter when retrying failed calls.',
    };

    const chunks = chunkArticle(article, 180, 40);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.articleId === 'kb_test_1')).toBe(true);
    expect(new Set(chunks.map((c) => c.chunkId)).size).toBe(chunks.length);
  });

  it('computes exact cosine similarity', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 5);
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 5);
    expect(cosineSimilarity([], [])).toBe(0);
  });

  it('ranks chunks descending by similarity and drops below similarity floor', () => {
    const a1: KnowledgeArticle = {
      id: 'kb_1',
      tenantId: 'tnt_acme',
      title: 'Webhooks',
      category: 'Security',
      active: true,
      citationCount: 0,
      updatedAt: new Date().toISOString(),
      content: 'Verify HMAC-SHA256 webhook signatures.',
    };
    const a2: KnowledgeArticle = {
      id: 'kb_2',
      tenantId: 'tnt_acme',
      title: 'Billing',
      category: 'Billing',
      active: true,
      citationCount: 0,
      updatedAt: new Date().toISOString(),
      content: 'Annual billing discounts.',
    };

    const chunks = [...chunkArticle(a1), ...chunkArticle(a2)];
    const vectors = new Map<string, number[]>([
      [chunks[0].contentHash, [0.95, 0.05]],
      [chunks[1].contentHash, [0.05, 0.95]],
    ]);

    const ranked = rankChunksByEmbedding(chunks, [1, 0], vectors, 4, 0.5);
    expect(ranked).toHaveLength(1);
    expect(ranked[0].articleId).toBe('kb_1');
    expect(ranked[0].similarity).toBeGreaterThan(0.9);
  });
});
