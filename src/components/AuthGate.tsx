import { useEffect, useState, type FormEvent } from 'react';
import { Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import type {
  AuthUser,
  PublicWorkspaceSummary,
  TenantPlan,
  TenantScopedWorkspace,
} from '../types';
import { api } from '../lib/api';

interface AuthGateProps {
  onAuthenticated: (payload: {
    token: string;
    user: AuthUser;
    workspace: TenantScopedWorkspace;
  }) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

type AuthTab = 'claim_or_signin' | 'register';

export function AuthGate({ onAuthenticated, darkMode, onToggleDarkMode }: AuthGateProps) {
  const [workspaces, setWorkspaces] = useState<PublicWorkspaceSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [tab, setTab] = useState<AuthTab>('claim_or_signin');
  const [selectedWsId, setSelectedWsId] = useState<string>('');

  // Claim / Sign-in form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ownerName, setOwnerName] = useState('');

  // New shop registration form
  const [orgName, setOrgName] = useState('');
  const [industry, setIndustry] = useState('D2C Retail & Support');
  const [plan, setPlan] = useState<TenantPlan>('Growth');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const res = await api.listWorkspaces();
        if (!active) return;
        setWorkspaces(res.workspaces);
        if (res.workspaces.length > 0) {
          const first = res.workspaces[0];
          setSelectedWsId(first.id);
          setEmail(first.defaultOwnerEmail);
          setOwnerName(first.defaultOwnerName);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to reach SupportPulse server.');
        }
      } finally {
        if (active) setLoadingList(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const selectedWs = workspaces.find((w) => w.id === selectedWsId);

  function handleSelectWorkspace(ws: PublicWorkspaceSummary) {
    setSelectedWsId(ws.id);
    setEmail(ws.defaultOwnerEmail);
    setOwnerName(ws.defaultOwnerName);
    setPassword('');
    setError(null);
  }

  async function handleClaimOrSignIn(e: FormEvent) {
    e.preventDefault();
    if (!selectedWs) return;
    setError(null);
    setSubmitting(true);
    try {
      if (!selectedWs.claimed) {
        const res = await api.claimWorkspace({
          tenantId: selectedWs.id,
          email: email.trim(),
          password,
          name: ownerName.trim(),
        });
        onAuthenticated(res);
      } else {
        const res = await api.login({ email: email.trim(), password });
        onAuthenticated(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.registerWorkspace({
        organizationName: orgName.trim(),
        industry: industry.trim(),
        plan,
        name: regName.trim(),
        email: regEmail.trim(),
        password: regPassword,
      });
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-zinc-50 dark:bg-zinc-950 flex flex-col">
      {/* Minimal Top Bar */}
      <header className="px-6 py-4 flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
        <span className="font-display font-bold text-base tracking-tight text-zinc-900 dark:text-zinc-100">
          SupportPulse
        </span>
        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="h-8 w-8 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Context Column */}
          <div className="lg:col-span-5 flex flex-col justify-between py-2 space-y-6">
            <div className="space-y-4">
              <h1 className="text-2xl font-display font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 text-balance">
                Tenant-isolated AI customer support desk
              </h1>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Sign in to a single isolated shop workspace. Every API route verifies your Bearer
                session token and blocks cross-tenant access on the server.
              </p>

              <div className="pt-2 space-y-3 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400">
                <div className="flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-zinc-900 dark:text-zinc-100 font-medium">
                      Strict Tenant Isolation:
                    </strong>{' '}
                    Each session only receives its own shop&apos;s inbox, KB, and audit logs.
                  </span>
                </div>
                <div className="flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-zinc-900 dark:text-zinc-100 font-medium">
                      PII Redaction &amp; Real RAG:
                    </strong>{' '}
                    Phones, emails, and addresses are masked before Gemini embeddings and retrieval.
                  </span>
                </div>
              </div>
            </div>

            <div className="text-xs text-zinc-500 dark:text-zinc-500">
              Includes English, Hindi (हिंदी), and Marathi (मराठी) support in Sanskruti Handlooms.
            </div>
          </div>

          {/* Right Auth Card */}
          <div className="lg:col-span-7 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-6 sm:p-7">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-950 mb-6">
              <button
                type="button"
                onClick={() => {
                  setTab('claim_or_signin');
                  setError(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === 'claim_or_signin'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                Sign In / Claim Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setError(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === 'register'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                Create New Shop
              </button>
            </div>

            {error && (
              <div className="mb-4 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2">
                {error}
              </div>
            )}

            {tab === 'claim_or_signin' ? (
              <form onSubmit={handleClaimOrSignIn} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-2">
                    Select Tenant Workspace
                  </label>
                  {loadingList ? (
                    <div className="text-xs text-zinc-500 py-3">Loading workspaces...</div>
                  ) : (
                    <div className="space-y-2">
                      {workspaces.map((ws) => {
                        const active = ws.id === selectedWsId;
                        return (
                          <button
                            key={ws.id}
                            type="button"
                            onClick={() => handleSelectWorkspace(ws)}
                            className={`w-full px-3.5 py-2.5 rounded-lg border text-left transition-colors flex items-center justify-between gap-3 ${
                              active
                                ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/25'
                                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-display font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                {ws.name}
                              </div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                {ws.industry} · {ws.plan}
                              </div>
                            </div>
                            <span
                              className={`text-[11px] font-medium shrink-0 ${
                                ws.claimed
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {ws.claimed ? 'Secured' : 'First-run setup'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {selectedWs && !selectedWs.claimed && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    Set an owner password to claim{' '}
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {selectedWs.name}
                    </span>
                    . Passwords are salted and hashed with scrypt on the server.
                  </p>
                )}

                {selectedWs && !selectedWs.claimed && (
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Operator Name
                    </label>
                    <input
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      required
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    {selectedWs && !selectedWs.claimed
                      ? 'Choose Owner Password (min 8 characters)'
                      : 'Password'}
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength={8}
                    required
                    placeholder="Enter at least 8 characters"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || !selectedWs}
                  className="w-full py-2.5 px-4 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
                >
                  {submitting
                    ? 'Authenticating...'
                    : selectedWs && !selectedWs.claimed
                      ? `Claim & Enter ${selectedWs.name}`
                      : `Sign In to ${selectedWs?.name ?? 'Workspace'}`}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Shop / Organization Name
                    </label>
                    <input
                      type="text"
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      required
                      placeholder="e.g. Kaveri Silks"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Industry
                    </label>
                    <input
                      type="text"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Your Name
                    </label>
                    <input
                      type="text"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      required
                      placeholder="Owner Name"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                      Owner Email
                    </label>
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      required
                      placeholder="owner@shop.in"
                      className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                    Password (min 8 characters)
                  </label>
                  <input
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    minLength={8}
                    required
                    placeholder="Choose a strong password"
                    className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                    Plan Tier
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['Starter', 'Growth', 'Enterprise'] as TenantPlan[]).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setPlan(tier)}
                        className={`py-2 px-3 rounded-lg text-xs font-medium border transition-colors ${
                          plan === tier
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                        }`}
                      >
                        {tier}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
                >
                  {submitting ? 'Creating Isolated Workspace...' : 'Create Workspace & Sign In'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
