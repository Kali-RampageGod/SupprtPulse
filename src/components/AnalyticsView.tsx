import { useMemo } from 'react';
import type {
  AuditEvent,
  Conversation,
  GuardrailConfig,
  KnowledgeArticle,
  Tenant,
} from '../types';
import { formatRelativeTime } from '../lib/format';

interface AnalyticsViewProps {
  tenant: Tenant;
  conversations: Conversation[];
  articles: KnowledgeArticle[];
  guardrails: GuardrailConfig;
  auditEvents: AuditEvent[];
}

export function AnalyticsView({
  tenant,
  conversations,
  articles,
  guardrails,
  auditEvents,
}: AnalyticsViewProps) {
  const stats = useMemo(() => {
    const total = conversations.length;
    const aiContained = conversations.filter(
      (c) => (c.status === 'ai_handling' || c.status === 'resolved') && !c.escalationReason
    ).length;
    const escalated = conversations.filter((c) => Boolean(c.escalationReason)).length;
    const needsHumanNow = conversations.filter((c) => c.status === 'needs_human').length;

    const scored = conversations.filter((c) => c.aiConfidence !== null);
    const avgConfidence =
      scored.length > 0
        ? Math.round(
            scored.reduce((sum, c) => sum + (c.aiConfidence ?? 0), 0) / scored.length
          )
        : 0;

    const containmentRate = total > 0 ? Math.round((aiContained / total) * 100) : 0;

    const statusCounts = {
      ai_handling: conversations.filter((c) => c.status === 'ai_handling').length,
      needs_human: needsHumanNow,
      human_handling: conversations.filter((c) => c.status === 'human_handling').length,
      resolved: conversations.filter((c) => c.status === 'resolved').length,
    };

    const sentimentCounts = {
      positive: conversations.filter((c) => c.sentiment === 'positive').length,
      neutral: conversations.filter((c) => c.sentiment === 'neutral').length,
      frustrated: conversations.filter((c) => c.sentiment === 'frustrated').length,
      urgent: conversations.filter((c) => c.sentiment === 'urgent').length,
    };

    return {
      total,
      aiContained,
      escalated,
      needsHumanNow,
      avgConfidence,
      containmentRate,
      statusCounts,
      sentimentCounts,
    };
  }, [conversations]);

  const topArticles = useMemo(
    () => [...articles].sort((a, b) => b.citationCount - a.citationCount).slice(0, 6),
    [articles]
  );

  const maxCitations = Math.max(1, ...topArticles.map((a) => a.citationCount));

  return (
    <div className="h-full overflow-y-auto bg-white dark:bg-zinc-950 px-8 py-6">
      <div className="max-w-5xl space-y-8 pb-12">
        {/* Header */}
        <div className="pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Support &amp; Guardrail Analytics
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Live containment, grounding confidence, and handoff metrics scoped exclusively to{' '}
            {tenant.name}.
          </p>
        </div>

        {/* 4-Column Flat KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-zinc-200 dark:border-zinc-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 dark:divide-zinc-800">
          <div className="p-5">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Active &amp; Archived Threads</div>
            <div className="text-2xl font-display font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
              {stats.total}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {stats.needsHumanNow} waiting for human review
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">AI Containment Rate</div>
            <div className="text-2xl font-display font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
              {stats.containmentRate}%
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              {stats.aiContained} of {stats.total} handled without escalation
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Mean Grounding Confidence</div>
            <div className="text-2xl font-display font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
              {stats.avgConfidence}%
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 font-mono tabular-nums">
              Threshold configured at {guardrails.confidenceThreshold}%
            </div>
          </div>

          <div className="p-5">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Guardrail Escalations</div>
            <div className="text-2xl font-display font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1.5">
              {stats.escalated}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              Safely handed off to specialists
            </div>
          </div>
        </div>

        {/* Queue Distribution & Sentiment */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-2">
          <section className="space-y-4">
            <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Queue State Distribution
            </h2>
            <div className="space-y-3.5">
              {[
                {
                  label: 'AI Handling',
                  count: stats.statusCounts.ai_handling,
                  color: 'bg-blue-600',
                },
                {
                  label: 'Needs Human Review',
                  count: stats.statusCounts.needs_human,
                  color: 'bg-amber-600',
                },
                {
                  label: 'Human Specialist Active',
                  count: stats.statusCounts.human_handling,
                  color: 'bg-emerald-600',
                },
                {
                  label: 'Resolved',
                  count: stats.statusCounts.resolved,
                  color: 'bg-zinc-400 dark:bg-zinc-600',
                },
              ].map((row) => {
                const pct = stats.total > 0 ? Math.round((row.count / stats.total) * 100) : 0;
                return (
                  <div key={row.label}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-zinc-700 dark:text-zinc-300">{row.label}</span>
                      <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                        {row.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                      <div className={`h-full ${row.color}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
              Customer Sentiment Breakdown
            </h2>
            <div className="space-y-3.5">
              {[
                {
                  label: 'Positive',
                  count: stats.sentimentCounts.positive,
                  color: 'bg-emerald-600',
                },
                {
                  label: 'Neutral',
                  count: stats.sentimentCounts.neutral,
                  color: 'bg-zinc-500',
                },
                {
                  label: 'Frustrated',
                  count: stats.sentimentCounts.frustrated,
                  color: 'bg-amber-600',
                },
                {
                  label: 'Urgent',
                  count: stats.sentimentCounts.urgent,
                  color: 'bg-red-600',
                },
              ].map((row) => {
                const pct = stats.total > 0 ? Math.round((row.count / stats.total) * 100) : 0;
                return (
                  <div key={row.label}>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-zinc-700 dark:text-zinc-300">{row.label}</span>
                      <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                        {row.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                      <div className={`h-full ${row.color}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Top Cited KB Articles Table */}
        <section className="pt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
          <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Most Cited Knowledge Base Articles
          </h2>
          <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  <th className="py-2.5 px-4">Article Title</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 w-44">Share</th>
                  <th className="py-2.5 px-4 text-right">Citations</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900 text-xs">
                {topArticles.map((doc) => {
                  const pct = Math.round((doc.citationCount / maxCitations) * 100);
                  return (
                    <tr
                      key={doc.id}
                      className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-medium text-zinc-900 dark:text-zinc-100">
                        {doc.title}
                      </td>
                      <td className="py-3 px-4 text-zinc-500 dark:text-zinc-400">{doc.category}</td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            doc.active
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-zinc-400'
                          }
                        >
                          {doc.active ? 'Indexed' : 'Paused'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full bg-blue-600"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                        {doc.citationCount}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Guardrail & Workspace Audit Log */}
        <section className="pt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
          <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Recent Guardrail &amp; Tenant Audit Log
          </h2>
          {auditEvents.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              No audit events recorded for this workspace yet.
            </p>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-b border-zinc-200 dark:border-zinc-800">
              {auditEvents.slice(0, 12).map((evt) => (
                <div
                  key={evt.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="text-zinc-900 dark:text-zinc-100">{evt.summary}</span>
                    <span className="text-zinc-400 mx-1.5">·</span>
                    <span className="text-zinc-500 dark:text-zinc-400">{evt.actor}</span>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500 shrink-0">
                    {formatRelativeTime(evt.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
