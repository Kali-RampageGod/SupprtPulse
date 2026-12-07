import { useEffect, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { AgentTone, GuardrailConfig, GuardrailStrictness } from '../types';

interface GuardrailsViewProps {
  guardrails: GuardrailConfig;
  onSave: (patch: Partial<GuardrailConfig>) => Promise<void>;
}

export function GuardrailsView({ guardrails, onSave }: GuardrailsViewProps) {
  const [form, setForm] = useState<GuardrailConfig>(guardrails);
  const [newKeyword, setNewKeyword] = useState('');
  const [newRule, setNewRule] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setForm(guardrails);
  }, [guardrails]);

  async function handleSave() {
    setSaving(true);
    try {
      await onSave(form);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2400);
    } finally {
      setSaving(false);
    }
  }

  function addKeyword() {
    const clean = newKeyword.trim();
    if (!clean) return;
    if (!form.escalationKeywords.includes(clean)) {
      setForm({ ...form, escalationKeywords: [...form.escalationKeywords, clean] });
    }
    setNewKeyword('');
  }

  function addRule() {
    const clean = newRule.trim();
    if (!clean) return;
    setForm({ ...form, prohibitedTopics: [...form.prohibitedTopics, clean] });
    setNewRule('');
  }

  return (
    <div className="h-full overflow-y-auto bg-white dark:bg-zinc-950 px-8 py-6">
      <div className="max-w-3xl space-y-8 pb-12">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
              AI Guardrails & Operational Limits
            </h1>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              Define strict knowledge boundaries, confidence ceilings, and automatic human handoff
              rules for this tenant.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            {savedNotice ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Saved Policies
              </>
            ) : saving ? (
              'Saving...'
            ) : (
              'Save Guardrails'
            )}
          </button>
        </div>

        {/* Agent Identity & Strictness */}
        <section className="space-y-5">
          <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
            01. Grounding Strictness & Persona
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                AI Agent Display Name
              </label>
              <input
                type="text"
                value={form.agentName}
                onChange={(e) => setForm({ ...form, agentName: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Response Tone
              </label>
              <select
                value={form.tone}
                onChange={(e) => setForm({ ...form, tone: e.target.value as AgentTone })}
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              >
                <option value="professional_concise">Professional & Concise</option>
                <option value="warm_empathetic">Warm & Empathetic</option>
                <option value="technical_direct">Technical & Direct</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Reply Language
              </label>
              <select
                value={form.replyLanguage}
                onChange={(e) =>
                  setForm({
                    ...form,
                    replyLanguage: e.target.value as GuardrailConfig['replyLanguage'],
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              >
                <option value="auto">Auto (English / हिंदी / मराठी)</option>
                <option value="en">English Only</option>
                <option value="hi">Hindi (हिंदी)</option>
                <option value="mr">Marathi (मराठी)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  id: 'strict_kb_only',
                  title: 'Strict KB Only',
                  desc: 'Answers exclusively from indexed articles. Escalates any gap immediately.',
                },
                {
                  id: 'balanced_citations',
                  title: 'Balanced Citations',
                  desc: 'Requires KB citations for factual claims; escalates when uncertain.',
                },
                {
                  id: 'assistive',
                  title: 'Assistive Triage',
                  desc: 'Guides troubleshooting broadly while honoring prohibited rules.',
                },
              ] as Array<{ id: GuardrailStrictness; title: string; desc: string }>
            ).map((opt) => {
              const selected = form.strictness === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setForm({ ...form, strictness: opt.id })}
                  className={`p-4 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/25'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <div className="text-xs font-display font-semibold text-zinc-900 dark:text-zinc-100">
                    {opt.title}
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* Confidence & Auto-Escalation */}
        <section className="pt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-5">
          <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
            02. Confidence Threshold & Human Handoff
          </h2>

          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Minimum Confidence Required to Answer Autonomously
              </span>
              <span className="font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                {form.confidenceThreshold}%
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={95}
              step={1}
              value={form.confidenceThreshold}
              onChange={(e) =>
                setForm({ ...form, confidenceThreshold: Number(e.target.value) })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] font-mono tabular-nums text-zinc-400 mt-1">
              <span>50% (More Autonomous)</span>
              <span>78% (Recommended)</span>
              <span>95% (Ultra-Conservative)</span>
            </div>
          </div>

          <div className="space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.autoEscalateOnLowConfidence}
                onChange={(e) =>
                  setForm({ ...form, autoEscalateOnLowConfidence: e.target.checked })
                }
                className="mt-0.5 rounded border-zinc-300 accent-blue-600"
              />
              <div>
                <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                  Auto-escalate when confidence falls below threshold
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Routes conversation to an online specialist instead of guessing.
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.autoEscalateOnFrustration}
                onChange={(e) =>
                  setForm({ ...form, autoEscalateOnFrustration: e.target.checked })
                }
                className="mt-0.5 rounded border-zinc-300 accent-blue-600"
              />
              <div>
                <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                  Auto-escalate on frustrated or urgent customer sentiment
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Prioritizes immediate human empathy whenever tension is detected.
                </div>
              </div>
            </label>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
              Fallback Handoff Message
            </label>
            <textarea
              rows={2}
              value={form.handoffMessage}
              onChange={(e) => setForm({ ...form, handoffMessage: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            />
          </div>
        </section>

        {/* Escalation Trigger Keywords */}
        <section className="pt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
          <div>
            <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
              03. Mandatory Escalation Triggers
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Any incoming message matching these terms automatically routes to a human agent.
            </p>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addKeyword();
                }
              }}
              placeholder="Add trigger keyword (e.g. chargeback, legal, outage)..."
              className="flex-1 px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            />
            <button
              type="button"
              onClick={addKeyword}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Trigger
            </button>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg">
            {form.escalationKeywords.map((kw) => (
              <div
                key={kw}
                className="px-3.5 py-2 flex items-center justify-between text-xs text-zinc-800 dark:text-zinc-200"
              >
                <span className="font-mono">{kw}</span>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      escalationKeywords: form.escalationKeywords.filter((k) => k !== kw),
                    })
                  }
                  aria-label={`Remove trigger ${kw}`}
                  className="text-zinc-400 hover:text-red-600 dark:hover:text-red-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Prohibited Topics / Hard Operational Rules */}
        <section className="pt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
          <div>
            <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
              04. Hard Operational Boundaries
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Explicit policy prohibitions enforced inside the model&apos;s system instructions.
            </p>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={newRule}
              onChange={(e) => setNewRule(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addRule();
                }
              }}
              placeholder="e.g. Never quote custom enterprise SLA penalties..."
              className="flex-1 px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            />
            <button
              type="button"
              onClick={addRule}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Rule
            </button>
          </div>

          <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-b border-zinc-200 dark:border-zinc-800">
            {form.prohibitedTopics.map((rule, index) => (
              <div
                key={`${rule}-${index}`}
                className="py-3 flex items-start justify-between gap-4 text-xs text-zinc-700 dark:text-zinc-300"
              >
                <span className="leading-relaxed">
                  <span className="font-mono tabular-nums text-zinc-400 mr-2">
                    {String(index + 1).padStart(2, '0')}.
                  </span>
                  {rule}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setForm({
                      ...form,
                      prohibitedTopics: form.prohibitedTopics.filter((_, i) => i !== index),
                    })
                  }
                  aria-label="Remove boundary rule"
                  className="text-zinc-400 hover:text-red-600 dark:hover:text-red-400 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
