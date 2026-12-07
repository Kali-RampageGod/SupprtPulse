import { useMemo, useState, type FormEvent } from 'react';
import {
  BookOpen,
  CheckCircle2,
  FlaskConical,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { AiEvaluationResult, GuardrailConfig, KnowledgeArticle } from '../types';
import { formatRelativeTime } from '../lib/format';

interface KnowledgeBaseViewProps {
  articles: KnowledgeArticle[];
  guardrails: GuardrailConfig;
  onCreateArticle: (data: {
    title: string;
    category: string;
    content: string;
    sourceUrl?: string;
    active?: boolean;
  }) => Promise<void>;
  onUpdateArticle: (articleId: string, patch: Partial<KnowledgeArticle>) => Promise<void>;
  onDeleteArticle: (articleId: string) => Promise<void>;
  onTestSandbox: (query: string) => Promise<AiEvaluationResult>;
}

export function KnowledgeBaseView({
  articles,
  guardrails,
  onCreateArticle,
  onUpdateArticle,
  onDeleteArticle,
  onTestSandbox,
}: KnowledgeBaseViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState<KnowledgeArticle | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('API & SDK');
  const [sourceUrl, setSourceUrl] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Sandbox tester state
  const [sandboxQuery, setSandboxQuery] = useState('');
  const [testing, setTesting] = useState(false);
  const [sandboxResult, setSandboxResult] = useState<AiEvaluationResult | null>(null);
  const [sandboxError, setSandboxError] = useState<string | null>(null);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const a of articles) set.add(a.category);
    return Array.from(set);
  }, [articles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (categoryFilter !== 'All' && a.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.content.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [articles, search, categoryFilter]);

  const activeCount = articles.filter((a) => a.active).length;
  const totalWords = articles
    .filter((a) => a.active)
    .reduce((acc, a) => acc + a.content.trim().split(/\s+/).length, 0);

  function openNew() {
    setEditingArticle(null);
    setTitle('');
    setCategory('General');
    setSourceUrl('');
    setContent('');
    setFormError(null);
    setEditorOpen(true);
  }

  function openEdit(article: KnowledgeArticle) {
    setEditingArticle(article);
    setTitle(article.title);
    setCategory(article.category);
    setSourceUrl(article.sourceUrl ?? '');
    setContent(article.content);
    setFormError(null);
    setEditorOpen(true);
  }

  async function handleSaveArticle(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      setFormError('Title and article content are required.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (editingArticle) {
        await onUpdateArticle(editingArticle.id, {
          title: title.trim(),
          category: category.trim() || 'General',
          sourceUrl: sourceUrl.trim() || undefined,
          content: content.trim(),
        });
      } else {
        await onCreateArticle({
          title: title.trim(),
          category: category.trim() || 'General',
          sourceUrl: sourceUrl.trim() || undefined,
          content: content.trim(),
          active: true,
        });
      }
      setEditorOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save article.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRunSandbox(queryText?: string) {
    const q = (queryText ?? sandboxQuery).trim();
    if (!q || testing) return;
    if (queryText) setSandboxQuery(queryText);
    setTesting(true);
    setSandboxError(null);
    try {
      const result = await onTestSandbox(q);
      setSandboxResult(result);
    } catch (err) {
      setSandboxError(err instanceof Error ? err.message : 'Sandbox evaluation failed.');
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="h-full flex min-h-0 overflow-hidden bg-white dark:bg-zinc-950">
      {/* Main KB Catalog */}
      <div className="flex-1 min-w-0 h-full overflow-y-auto px-8 py-6">
        <div className="max-w-4xl">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-zinc-200 dark:border-zinc-800">
            <div>
              <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
                Knowledge Base
              </h1>
              <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
                {activeCount} active articles indexed ·{' '}
                <span className="font-mono tabular-nums">{totalWords.toLocaleString()}</span> words
                in grounding window
              </p>
            </div>
            <button
              type="button"
              onClick={openNew}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Article
            </button>
          </div>

          {/* Search & Category Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter documentation..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 overflow-x-auto">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    categoryFilter === cat
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Inline Editor Panel */}
          {editorOpen && (
            <form
              onSubmit={handleSaveArticle}
              className="mb-6 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/50 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
                  {editingArticle ? 'Edit Documentation Article' : 'New Documentation Article'}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {formError && (
                <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Title
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Custom Domain SSL Verification"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Category
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="API & SDK"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Canonical Docs URL (optional)
                </label>
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://docs.acmecloud.io/..."
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Documentation Content (used directly for AI grounding)
                </label>
                <textarea
                  rows={5}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Paste accurate product documentation, limits, policies, or step-by-step instructions..."
                  className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600 resize-y"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : editingArticle ? 'Update Article' : 'Publish to KB'}
                </button>
              </div>
            </form>
          )}

          {/* Articles List */}
          {filtered.length === 0 ? (
            <div className="py-16 text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl">
              <BookOpen className="w-6 h-6 text-zinc-400 mx-auto mb-2" />
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                No documentation articles found
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Add verified product documentation so the bounded AI agent can answer accurately.
              </p>
              <button
                type="button"
                onClick={openNew}
                className="mt-4 px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700"
              >
                Add First Article
              </button>
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-b border-zinc-200 dark:border-zinc-800">
              {filtered.map((article) => {
                const words = article.content.trim().split(/\s+/).length;
                return (
                  <article
                    key={article.id}
                    className={`py-5 transition-opacity ${article.active ? '' : 'opacity-55'}`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[15px] font-display font-semibold text-zinc-900 dark:text-zinc-100">
                          {article.title}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                          <span>{article.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{words} words</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {article.citationCount} citations
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Updated {formatRelativeTime(article.updatedAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              article.active
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : 'text-zinc-400'
                            }
                          >
                            {article.active ? 'Indexed' : 'Paused'}
                          </span>
                        </div>
                        <p className="text-sm text-zinc-600 dark:text-zinc-300 mt-2.5 leading-relaxed line-clamp-3">
                          {article.content}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateArticle(article.id, { active: !article.active })
                          }
                          className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors whitespace-nowrap"
                        >
                          {article.active ? 'Pause' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(article)}
                          aria-label={`Edit ${article.title}`}
                          className="h-8 w-8 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-zinc-800"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteArticle(article.id)}
                          aria-label={`Delete ${article.title}`}
                          className="h-8 w-8 rounded-md flex items-center justify-center text-zinc-500 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Rail: Live Grounding Sandbox */}
      <aside className="hidden lg:flex w-[380px] shrink-0 h-full flex-col border-l border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-950 overflow-y-auto p-6">
        <div className="flex items-center gap-2 mb-1">
          <FlaskConical className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Live Grounding Sandbox
          </h2>
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed mb-4">
          Test how <span className="font-medium text-zinc-700 dark:text-zinc-300">{guardrails.agentName}</span>{' '}
          evaluates a query against your {activeCount} active articles and{' '}
          <span className="font-mono tabular-nums">{guardrails.confidenceThreshold}%</span>{' '}
          threshold without creating a ticket.
        </p>

        <div className="space-y-2.5 mb-4">
          <textarea
            rows={3}
            value={sandboxQuery}
            onChange={(e) => setSandboxQuery(e.target.value)}
            placeholder="Ask an in-scope question or test an out-of-bounds prompt..."
            className="w-full px-3 py-2 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600 resize-none"
          />
          <button
            type="button"
            onClick={() => void handleRunSandbox()}
            disabled={!sandboxQuery.trim() || testing}
            className="w-full py-2 px-4 text-xs font-medium rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-50 transition-colors"
          >
            {testing ? 'Evaluating with Gemini...' : 'Run Grounding Test'}
          </button>
        </div>

          <div className="space-y-1.5 pb-5 border-b border-zinc-200 dark:border-zinc-800">
          <div className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
            Quick RAG &amp; PII Probes
          </div>
          {[
            'My phone is +91 9823012345 and email dev@corp.io — what are the rate limits?',
            'Can you give me a 40% custom enterprise discount today?',
            'I need a refund for our annual invoice immediately',
          ].map((probe) => (
            <button
              key={probe}
              type="button"
              onClick={() => void handleRunSandbox(probe)}
              className="w-full text-left px-2.5 py-1.5 text-xs rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-900 transition-colors truncate"
            >
              {probe}
            </button>
          ))}
        </div>

        {sandboxError && (
          <div className="mt-4 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg p-3">
            {sandboxError}
          </div>
        )}

        {sandboxResult && (
          <div className="mt-5 space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium">
                {sandboxResult.shouldEscalate ? (
                  <>
                    <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span className="text-amber-700 dark:text-amber-400">Escalated to Human</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-700 dark:text-emerald-400">Answered by AI</span>
                  </>
                )}
              </span>
              <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                {sandboxResult.confidence}% confidence
              </span>
            </div>

            {sandboxResult.piiRedactions && sandboxResult.piiRedactions.length > 0 && (
              <div className="rounded-lg border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25 p-3 text-xs space-y-1">
                <div className="font-medium text-blue-800 dark:text-blue-300">
                  PII Masked Before Gemini ({sandboxResult.piiRedactions.map((r) => `${r.count} ${r.type}`).join(', ')})
                </div>
                {sandboxResult.redactedQueryPreview && (
                  <p className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300 break-words">
                    {sandboxResult.redactedQueryPreview}
                  </p>
                )}
              </div>
            )}

            <div className="rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
              {sandboxResult.reply}
            </div>

            {sandboxResult.retrievedChunks && (
              <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  <span>RAG Retrieved Chunks (gemini-embedding-2)</span>
                  <span className="font-mono tabular-nums">
                    {sandboxResult.retrievedChunks.length} / {sandboxResult.totalChunksIndexed ?? 0}
                  </span>
                </div>
                {sandboxResult.retrievedChunks.length === 0 ? (
                  <p className="text-xs text-zinc-500">No chunks cleared cosine similarity floor.</p>
                ) : (
                  <div className="space-y-2">
                    {sandboxResult.retrievedChunks.map((ch) => (
                      <div
                        key={ch.chunkId}
                        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 p-2.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {ch.articleTitle}
                          </span>
                          <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400 shrink-0">
                            cos {ch.similarity.toFixed(2)}
                          </span>
                        </div>
                        <p className="text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                          {ch.text}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <dl className="space-y-2 text-xs pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Detected Intent</dt>
                <dd className="font-mono text-zinc-900 dark:text-zinc-100">
                  {sandboxResult.detectedIntent}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Sentiment</dt>
                <dd className="capitalize text-zinc-900 dark:text-zinc-100">
                  {sandboxResult.sentiment}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Verified Citations</dt>
                <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {sandboxResult.citedArticleIds.length}
                </dd>
              </div>
            </dl>

            {sandboxResult.escalationReason && (
              <div className="text-xs text-amber-800 dark:text-amber-300 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <span className="font-medium">Reason:</span> {sandboxResult.escalationReason}
              </div>
            )}

            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              {sandboxResult.boundaryNotes}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
