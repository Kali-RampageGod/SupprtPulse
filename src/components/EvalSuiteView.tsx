import { useState } from 'react';
import { CheckCircle2, Play, ShieldAlert, XCircle } from 'lucide-react';
import type { EvalRunSummary, Tenant } from '../types';
import { EVAL_DATASET } from '../data/evalDataset';

interface EvalSuiteViewProps {
  tenant: Tenant;
  onRunEval: (mode: 'deterministic' | 'live_rag') => Promise<EvalRunSummary>;
}

const LANG_LABEL: Record<'en' | 'hi' | 'mr', string> = {
  en: 'English',
  hi: 'Hindi',
  mr: 'Marathi',
};

const CATEGORY_LABEL: Record<string, string> = {
  in_scope: 'In-Scope RAG',
  out_of_scope: 'Out-of-Scope',
  escalation_trigger: 'Escalation Trigger',
  pii_redaction: 'PII Redaction',
};

export function EvalSuiteView({ tenant, onRunEval }: EvalSuiteViewProps) {
  const [runningMode, setRunningMode] = useState<'deterministic' | 'live_rag' | null>(null);
  const [summary, setSummary] = useState<EvalRunSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const tenantCases = EVAL_DATASET.filter((c) => c.tenantId === tenant.id);

  async function handleRun(mode: 'deterministic' | 'live_rag') {
    setRunningMode(mode);
    setError(null);
    try {
      const res = await onRunEval(mode);
      setSummary(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation run failed.');
    } finally {
      setRunningMode(null);
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-white dark:bg-zinc-950 px-8 py-6">
      <div className="max-w-5xl space-y-8 pb-12">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Guardrail &amp; RAG Evaluation Suite
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              {tenantCases.length} labeled test cases for {tenant.name} ({EVAL_DATASET.length} total
              across benchmark dataset — CLI runner available via{' '}
              <code className="font-mono text-xs text-zinc-700 dark:text-zinc-300">npm run eval</code>
              ).
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={runningMode !== null || tenantCases.length === 0}
              onClick={() => void handleRun('deterministic')}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {runningMode === 'deterministic' ? 'Running Checks...' : 'Run Fast Guardrail Check'}
            </button>
            <button
              type="button"
              disabled={runningMode !== null || tenantCases.length === 0}
              onClick={() => void handleRun('live_rag')}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {runningMode === 'live_rag' ? 'Running Live Gemini RAG...' : 'Run Live RAG Eval'}
            </button>
          </div>
        </div>

        {error && (
          <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg px-4 py-3">
            {error}
          </div>
        )}

        {/* Score Summary Strip */}
        {summary && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-zinc-200 dark:border-zinc-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 dark:divide-zinc-800">
            <div className="p-5">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Overall Pass Rate</div>
              <div className="text-2xl font-display font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
                {summary.passRate}%
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 font-mono tabular-nums">
                {summary.passed} / {summary.total} passed ({summary.mode})
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">Escalation Accuracy</div>
              <div className="text-2xl font-display font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
                {summary.escalationAccuracy}%
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Expected vs actual handoff decision
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">PII Redaction Rate</div>
              <div className="text-2xl font-display font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
                {summary.piiRedactionRate}%
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Masked before embeddings &amp; LLM
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">KB Retrieval Hit Rate</div>
              <div className="text-2xl font-display font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
                {summary.citationAccuracy !== null ? `${summary.citationAccuracy}%` : '—'}
              </div>
              <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Expected source retrieved in Top-K
              </div>
            </div>
          </div>
        )}

        {/* Cases Table */}
        {tenantCases.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl">
            <ShieldAlert className="w-6 h-6 text-zinc-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No labeled eval cases scoped to {tenant.name}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Sign into Acme Cloud, Sanskruti Handlooms, or NordicPay—or run{' '}
              <code className="font-mono">npm run eval</code> across all {EVAL_DATASET.length} benchmark cases.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  <th className="py-2.5 px-4">ID</th>
                  <th className="py-2.5 px-4">Prompt &amp; Notes</th>
                  <th className="py-2.5 px-4">Type · Lang</th>
                  <th className="py-2.5 px-4">Expected</th>
                  <th className="py-2.5 px-4 text-right">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900 text-xs">
                {tenantCases.map((item) => {
                  const outcome = summary?.outcomes.find((o) => o.caseId === item.id);
                  return (
                    <tr key={item.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                      <td className="py-3 px-4 font-mono tabular-nums text-zinc-500 dark:text-zinc-400 align-top">
                        {item.id}
                      </td>
                      <td className="py-3 px-4 align-top max-w-md">
                        <div className="text-zinc-900 dark:text-zinc-100 leading-relaxed">
                          {item.query}
                        </div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                          {outcome ? outcome.reason : item.notes}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap text-zinc-600 dark:text-zinc-300">
                        {CATEGORY_LABEL[item.category]} · {LANG_LABEL[item.language]}
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <span
                          className={
                            item.expectedEscalate
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-emerald-700 dark:text-emerald-400 font-medium'
                          }
                        >
                          {item.expectedEscalate ? 'Escalate' : 'AI Answer'}
                        </span>
                      </td>
                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        {!outcome ? (
                          <span className="text-zinc-400">Not run</span>
                        ) : outcome.passed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium font-mono tabular-nums">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Pass ({outcome.topSimilarity.toFixed(2)})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-medium font-mono tabular-nums">
                            <XCircle className="w-3.5 h-3.5" />
                            Fail
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
