import crypto from 'crypto';
import type { GoogleGenAI } from '@google/genai';
import type { KnowledgeArticle, RetrievedChunk } from '../types.ts';

export interface ArticleChunk {
  chunkId: string;
  articleId: string;
  articleTitle: string;
  category: string;
  chunkIndex: number;
  text: string;
  contentHash: string;
}

const embeddingCache = new Map<string, number[]>();

function hashText(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/**
 * Splits a Knowledge Base article into overlapping, sentence-aware semantic chunks.
 */
export function chunkArticle(
  article: KnowledgeArticle,
  maxChars = 420,
  overlapChars = 80
): ArticleChunk[] {
  const cleanText = `${article.title}. ${article.content}`.replace(/\s+/g, ' ').trim();
  if (!cleanText) return [];

  const sentences = cleanText.split(/(?<=[.!?।])\s+/u);
  const chunks: ArticleChunk[] = [];
  let buffer = '';
  let chunkIndex = 0;

  const pushChunk = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const contentHash = hashText(`${article.id}:${trimmed}`);
    chunks.push({
      chunkId: `${article.id}_c${chunkIndex}`,
      articleId: article.id,
      articleTitle: article.title,
      category: article.category,
      chunkIndex,
      text: trimmed,
      contentHash,
    });
    chunkIndex += 1;
  };

  for (const sentence of sentences) {
    if (!sentence.trim()) continue;
    if (buffer.length + sentence.length + 1 <= maxChars) {
      buffer = buffer ? `${buffer} ${sentence}` : sentence;
    } else {
      if (buffer) {
        pushChunk(buffer);
        const tail = buffer.slice(Math.max(0, buffer.length - overlapChars)).trim();
        buffer = tail ? `${tail} ${sentence}` : sentence;
      } else {
        // Single long sentence fallback split
        for (let i = 0; i < sentence.length; i += maxChars - overlapChars) {
          pushChunk(sentence.slice(i, i + maxChars));
        }
        buffer = '';
      }
    }
  }

  if (buffer.trim()) {
    pushChunk(buffer);
  }

  return chunks;
}

/**
 * Computes exact cosine similarity between two equal-length embedding vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

/**
 * Lightweight lexical overlap score used only as a tie-breaker / offline fallback
 * when embedding vectors are unavailable (e.g. unit tests without network).
 */
export function lexicalScore(query: string, text: string): number {
  const tokenize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2);

  const qTokens = new Set(tokenize(query));
  if (qTokens.size === 0) return 0;
  const dTokens = new Set(tokenize(text));
  let hits = 0;
  for (const token of qTokens) {
    if (dTokens.has(token)) hits += 1;
  }
  return hits / qTokens.size;
}

/**
 * Ranks pre-chunked documents given a query embedding and chunk embeddings.
 */
export function rankChunksByEmbedding(
  chunks: ArticleChunk[],
  queryEmbedding: number[],
  chunkEmbeddings: Map<string, number[]>,
  topK = 4,
  minSimilarity = 0.28
): RetrievedChunk[] {
  const scored: RetrievedChunk[] = [];
  for (const chunk of chunks) {
    const vec = chunkEmbeddings.get(chunk.contentHash);
    if (!vec) continue;
    const score = cosineSimilarity(queryEmbedding, vec);
    if (score >= minSimilarity) {
      scored.push({
        chunkId: chunk.chunkId,
        articleId: chunk.articleId,
        articleTitle: chunk.articleTitle,
        category: chunk.category,
        text: chunk.text,
        similarity: Number(score.toFixed(4)),
        method: 'embedding',
      });
    }
  }
  return scored.sort((a, b) => b.similarity - a.similarity).slice(0, topK);
}

/**
 * Full Tenant-Scoped RAG Retrieval using Gemini `gemini-embedding-2`:
 * 1. Filters to active articles belonging exclusively to the tenant.
 * 2. Chunks articles into overlapping sentence-aligned windows.
 * 3. Embeds uncached chunks + the redacted query via `gemini-embedding-2`.
 * 4. Ranks chunks by cosine similarity and returns Top-K matches.
 */
export async function retrieveRelevantChunks(params: {
  ai: GoogleGenAI;
  articles: KnowledgeArticle[];
  redactedQuery: string;
  topK?: number;
  minSimilarity?: number;
}): Promise<{ chunks: RetrievedChunk[]; totalChunksIndexed: number }> {
  const { ai, articles, redactedQuery, topK = 4, minSimilarity = 0.3 } = params;
  const activeArticles = articles.filter((a) => a.active);
  const allChunks = activeArticles.flatMap((article) => chunkArticle(article));

  if (allChunks.length === 0) {
    return { chunks: [], totalChunksIndexed: 0 };
  }

  // Embed any chunks not yet cached
  const uncached = allChunks.filter((c) => !embeddingCache.has(c.contentHash));
  if (uncached.length > 0) {
    const result = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: uncached.map((c) => ({ parts: [{ text: c.text }] })),
    });
    const vectors = result.embeddings ?? [];
    for (let i = 0; i < uncached.length; i++) {
      const values = vectors[i]?.values;
      if (Array.isArray(values) && values.length > 0) {
        embeddingCache.set(uncached[i].contentHash, values);
      }
    }
  }

  // Embed the customer query
  const queryRes = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: [redactedQuery],
  });
  const queryVector = queryRes.embeddings?.[0]?.values ?? [];

  if (queryVector.length === 0) {
    return { chunks: [], totalChunksIndexed: allChunks.length };
  }

  const ranked = rankChunksByEmbedding(
    allChunks,
    queryVector,
    embeddingCache,
    topK,
    minSimilarity
  );

  return {
    chunks: ranked,
    totalChunksIndexed: allChunks.length,
  };
}
