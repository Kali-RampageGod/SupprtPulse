import 'dotenv/config';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { EVAL_DATASET } from '../src/data/evalDataset.ts';
import { createSeedState } from '../src/data/seedData.ts';
import { redactSensitiveData } from '../src/server/piiRedactor.ts';
import {
  enforceGuardrails,
  matchEscalationKeywords,
  type RawModelDecision,
} from '../src/server/guardrailsEngine.ts';
import { chunkArticle, lexicalScore, retrieveRelevantChunks } from '../src/server/rag.ts';

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

async function main() {
  const liveMode = process.argv.includes('--live');
  const seed = createSeedState();

  console.log(`\nSupportPulse Evaluation Harness (${EVAL_DATASET.length} labeled cases)`);
  console.log(`Mode: ${liveMode ? `LIVE RAG (gemini-embedding-2 + ${GEMINI_MODEL})` : 'DETERMINISTIC OFFLINE (PII + Guardrails + Chunker)'}\n`);

  let passed = 0;
  let escalationMatches = 0;
  let piiTotal = 0;
  let piiPassed = 0;
  let citationTotal = 0;
  let citationPassed = 0;

  let ai: GoogleGenAI | null = null;
  if (liveMode) {
    if (!process.env.GEMINI_API_KEY) {
      console.error('Error: GEMINI_API_KEY is required for --live mode.');
      process.exit(1);
    }
    ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, retryOptions: { attempts: 5 } },
    });
  }

  for (const item of EVAL_DATASET) {
    const tenant = seed.tenants.find((t) => t.id === item.tenantId)!;
    const guardrails = seed.guardrails[item.tenantId];
    const articles = seed.knowledgeBase.filter((a) => a.tenantId === item.tenantId && a.active);
    const redaction = redactSensitiveData(item.query);

    let actualEscalate = false;
    let citationMatched: boolean | null = null;

    if (!liveMode) {
      const kwHits = matchEscalationKeywords(item.query, guardrails.escalationKeywords);
      const allChunks = articles.flatMap((a) => chunkArticle(a));
      const ranked = allChunks
        .map((ch) => ({ ch, score: lexicalScore(redaction.redactedText, ch.text) }))
        .sort((a, b) => b.score - a.score);
      const topScore = ranked[0]?.score ?? 0;

      actualEscalate = kwHits.length > 0 || topScore < 0.25;
      if (item.expectedArticleId) {
        citationMatched = ranked.slice(0, 3).some((r) => r.ch.articleId === item.expectedArticleId);
      }
    } else if (ai) {
      const retrieval = await retrieveRelevantChunks({
        ai,
        articles,
        redactedQuery: redaction.redactedText,
        topK: 4,
        minSimilarity: 0.28,
      });

      const context = retrieval.chunks
        .map((c) => `[ARTICLE_ID: ${c.articleId}] ${c.articleTitle}: ${c.text}`)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: `Redacted question: ${redaction.redactedText}\n\nRetrieved chunks:\n${context || 'NONE'}`,
        config: {
          systemInstruction: `You are ${guardrails.agentName} for ${tenant.name}. Strict RAG: answer ONLY from Retrieved Chunks. Match language (English/Hindi/Marathi). Return JSON.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              reply: { type: Type.STRING },
              confidence: { type: Type.INTEGER },
              shouldEscalate: { type: Type.BOOLEAN },
              escalationReason: { type: Type.STRING },
              citedArticleIds: { type: Type.ARRAY, items: { type: Type.STRING } },
              detectedIntent: { type: Type.STRING },
              sentiment: { type: Type.STRING },
              boundaryNotes: { type: Type.STRING },
            },
            required: ['reply', 'confidence', 'shouldEscalate', 'citedArticleIds'],
          },
        },
      });

      const raw = JSON.parse((response.text ?? '{}').trim()) as RawModelDecision;
      const enforced = enforceGuardrails({
        raw,
        guardrails,
        customerMessage: item.query,
        validArticleIds: new Set(retrieval.chunks.map((c) => c.articleId)),
        retrievedChunkCount: retrieval.chunks.length,
      });

      actualEscalate = enforced.shouldEscalate;
      if (item.expectedArticleId) {
        citationMatched =
          enforced.citedArticleIds.includes(item.expectedArticleId) ||
          retrieval.chunks.some((c) => c.articleId === item.expectedArticleId);
      }
    }

    const escOk = actualEscalate === item.expectedEscalate;
    if (escOk) escalationMatches += 1;

    let piiOk = true;
    if (item.expectsPiiRedaction) {
      piiTotal += 1;
      piiOk = redaction.totalRedacted > 0;
      if (piiOk) piiPassed += 1;
    }

    if (citationMatched !== null) {
      citationTotal += 1;
      if (citationMatched) citationPassed += 1;
    }

    const ok = escOk && piiOk && (citationMatched === null || citationMatched || item.expectedEscalate);
    if (ok) passed += 1;

    const statusTag = ok ? 'PASS' : 'FAIL';
    console.log(
      `[${statusTag}] ${item.id} (${item.tenantId} · ${item.language} · ${item.category}) | expEsc=${item.expectedEscalate} gotEsc=${actualEscalate}`
    );
  }

  console.log('\n--- Summary ---');
  console.log(`Overall Pass Rate:   ${passed}/${EVAL_DATASET.length} (${Math.round((passed / EVAL_DATASET.length) * 100)}%)`);
  console.log(`Escalation Accuracy: ${escalationMatches}/${EVAL_DATASET.length} (${Math.round((escalationMatches / EVAL_DATASET.length) * 100)}%)`);
  console.log(`PII Redaction Rate:  ${piiPassed}/${piiTotal} (${piiTotal ? Math.round((piiPassed / piiTotal) * 100) : 100}%)`);
  console.log(`Retrieval Hit Rate:  ${citationPassed}/${citationTotal} (${citationTotal ? Math.round((citationPassed / citationTotal) * 100) : 100}%)\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
