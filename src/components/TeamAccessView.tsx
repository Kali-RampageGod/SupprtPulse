import { useState, type FormEvent } from 'react';
import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type {
  Macro,
  MemberAvailability,
  MemberRole,
  TeamMember,
  Tenant,
} from '../types';
import { Avatar } from './Avatar';

interface TeamAccessViewProps {
  tenant: Tenant;
  teamMembers: TeamMember[];
  macros: Macro[];
  sseConnected: boolean;
  onInviteMember: (body: {
    name: string;
    email: string;
    role: MemberRole;
    password: string;
  }) => Promise<void>;
  onUpdateMember: (
    memberId: string,
    patch: { role?: MemberRole; availability?: MemberAvailability }
  ) => Promise<void>;
  onRemoveMember: (memberId: string) => Promise<void>;
  onCreateMacro: (body: {
    shortcut: string;
    title: string;
    body: string;
    category: string;
  }) => Promise<void>;
  onDeleteMacro: (macroId: string) => Promise<void>;
  onProbeCrossTenant: () => Promise<{ status: number; message: string }>;
}

export function TeamAccessView({
  tenant,
  teamMembers,
  macros,
  sseConnected,
  onInviteMember,
  onUpdateMember,
  onRemoveMember,
  onCreateMacro,
  onDeleteMacro,
  onProbeCrossTenant,
}: TeamAccessViewProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<MemberRole>('Agent');
  const [password, setPassword] = useState('');
  const [inviting, setInviting] = useState(false);
  const [teamError, setTeamError] = useState<string | null>(null);

  const [shortcut, setShortcut] = useState('');
  const [macroTitle, setMacroTitle] = useState('');
  const [macroCategory, setMacroCategory] = useState('General');
  const [macroBody, setMacroBody] = useState('');
  const [savingMacro, setSavingMacro] = useState(false);

  const [probeResult, setProbeResult] = useState<{ status: number; message: string } | null>(null);
  const [probing, setProbing] = useState(false);

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim() || password.length < 8) {
      setTeamError('Enter a name, email and a temporary password of at least 8 characters.');
      return;
    }
    setInviting(true);
    setTeamError(null);
    try {
      await onInviteMember({ name: name.trim(), email: email.trim(), role, password });
      setName('');
      setEmail('');
      setRole('Agent');
      setPassword('');
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Failed to invite member.');
    } finally {
      setInviting(false);
    }
  }

  async function runTeamAction(action: Promise<void>) {
    setTeamError(null);
    try {
      await action;
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Action failed.');
    }
  }

  async function handleAddMacro(e: FormEvent) {
    e.preventDefault();
    if (!shortcut.trim() || !macroTitle.trim() || !macroBody.trim()) return;
    setSavingMacro(true);
    try {
      await onCreateMacro({
        shortcut: shortcut.trim(),
        title: macroTitle.trim(),
        category: macroCategory.trim() || 'General',
        body: macroBody.trim(),
      });
      setShortcut('');
      setMacroTitle('');
      setMacroBody('');
    } finally {
      setSavingMacro(false);
    }
  }

  async function handleProbe() {
    setProbing(true);
    try {
      const res = await onProbeCrossTenant();
      setProbeResult(res);
    } finally {
      setProbing(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-white dark:bg-zinc-950 px-8 py-6">
      <div className="max-w-4xl space-y-10 pb-12">
        <div className="pb-6 border-b border-zinc-200 dark:border-zinc-800">
          <h1 className="text-xl font-display font-semibold text-zinc-900 dark:text-zinc-100">
            Team, RBAC &amp; Tenant Isolation
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Manage operator roles, live escalation routing availability, canned macros, and
            verified tenant boundaries for {tenant.name}.
          </p>
        </div>

        {/* RBAC Team Table */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
              01. Support Specialists &amp; Roles
            </h2>
            <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
              {teamMembers.length} members
            </span>
          </div>

          <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  <th className="py-2.5 px-4">Member</th>
                  <th className="py-2.5 px-4">RBAC Role</th>
                  <th className="py-2.5 px-4">Routing Availability</th>
                  <th className="py-2.5 px-4 text-right">Assigned</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900 text-xs">
                {teamMembers.map((m) => (
                  <tr key={m.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <Avatar name={m.name} src={m.avatarUrl} size="sm" />
                        <div>
                          <div className="font-medium text-zinc-900 dark:text-zinc-100">
                            {m.name}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            {m.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={m.role}
                        onChange={(e) =>
                          void runTeamAction(onUpdateMember(m.id, { role: e.target.value as MemberRole }))
                        }
                        className="px-2 py-1 text-xs rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                      >
                        <option value="Owner">Owner</option>
                        <option value="Admin">Admin</option>
                        <option value="Agent">Agent</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={m.availability}
                        onChange={(e) =>
                          void runTeamAction(
                            onUpdateMember(m.id, {
                              availability: e.target.value as MemberAvailability,
                            })
                          )
                        }
                        className="px-2 py-1 text-xs rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                      >
                        <option value="online">Online (Receives Escalations)</option>
                        <option value="away">Away</option>
                        <option value="offline">Offline</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {m.activeTickets}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={teamMembers.length <= 1}
                        onClick={() => void runTeamAction(onRemoveMember(m.id))}
                        aria-label={`Remove ${m.name}`}
                        className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form onSubmit={handleInvite} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 pt-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              className="px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.io"
              className="px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Temporary password"
              autoComplete="new-password"
              className="px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as MemberRole)}
              className="px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
            >
              <option value="Agent">Agent</option>
              <option value="Admin">Admin</option>
              <option value="Owner">Owner</option>
            </select>
            <button
              type="submit"
              disabled={inviting}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {inviting ? 'Inviting...' : 'Invite Member'}
            </button>
          </form>
          {teamError && <p className="text-xs text-red-600 dark:text-red-400">{teamError}</p>}
        </section>

        {/* Canned Macros Library */}
        <section className="pt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
          <div>
            <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
              02. Canned Reply Macros
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Reusable specialist responses available directly inside the Inbox composer.
            </p>
          </div>

          <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-b border-zinc-200 dark:border-zinc-800">
            {macros.map((m) => (
              <div key={m.id} className="py-3.5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono font-medium text-blue-600 dark:text-blue-400">
                      {m.shortcut}
                    </span>
                    <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                      ·
                    </span>
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">{m.title}</span>
                    <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                      ·
                    </span>
                    <span className="text-zinc-500 dark:text-zinc-400">{m.category}</span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-1 leading-relaxed">
                    {m.body}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onDeleteMacro(m.id)}
                  aria-label={`Delete macro ${m.title}`}
                  className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 dark:hover:text-red-400 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddMacro} className="space-y-3 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={shortcut}
                onChange={(e) => setShortcut(e.target.value)}
                placeholder="/shortcut"
                className="px-3 py-2 text-xs font-mono rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              />
              <input
                type="text"
                value={macroTitle}
                onChange={(e) => setMacroTitle(e.target.value)}
                placeholder="Macro title"
                className="px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              />
              <input
                type="text"
                value={macroCategory}
                onChange={(e) => setMacroCategory(e.target.value)}
                placeholder="Category (e.g. Billing)"
                className="px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              />
            </div>
            <div className="flex gap-2.5">
              <input
                type="text"
                value={macroBody}
                onChange={(e) => setMacroBody(e.target.value)}
                placeholder="Full reply body inserted when agent clicks macro..."
                className="flex-1 px-3 py-2 text-xs rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={savingMacro || !shortcut.trim() || !macroTitle.trim() || !macroBody.trim()}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 whitespace-nowrap"
              >
                Save Macro
              </button>
            </div>
          </form>
        </section>

        {/* Tenant Isolation & SSE Verification */}
        <section className="pt-6 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
          <h2 className="text-sm font-display font-semibold text-zinc-900 dark:text-zinc-100">
            03. Tenant Partition, SSE Stream &amp; Isolation Proof
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">Tenant ID</dt>
              <dd className="font-mono text-zinc-900 dark:text-zinc-100 mt-0.5">{tenant.id}</dd>
            </div>
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">Public Widget Key</dt>
              <dd className="font-mono text-zinc-900 dark:text-zinc-100 mt-0.5">
                {tenant.publicKey}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">Real-Time Event Stream</dt>
              <dd className="text-zinc-900 dark:text-zinc-100 mt-0.5">
                {sseConnected ? 'Connected via authenticated SSE' : 'Disconnected'}
              </dd>
            </div>
            <div>
              <dt className="text-zinc-500 dark:text-zinc-400">Metered AI Resolutions</dt>
              <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-0.5">
                {tenant.aiCreditsUsed.toLocaleString()} / {tenant.aiCreditsLimit.toLocaleString()}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Test server-side isolation by sending an authenticated request targeting another
              tenant&apos;s API route.
            </p>
            <button
              type="button"
              disabled={probing}
              onClick={() => void handleProbe()}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-1.5 whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              {probing ? 'Testing...' : 'Verify 403 Cross-Tenant Block'}
            </button>
          </div>

          {probeResult && (
            <div className="text-xs rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 px-4 py-2.5 text-emerald-900 dark:text-emerald-300 font-mono">
              HTTP {probeResult.status} — {probeResult.message}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
