import { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  Check,
  ChevronDown,
  Inbox,
  MessageSquareCode,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Users,
} from 'lucide-react';
import type { TeamMember, Tenant } from '../types';
import { Avatar } from './Avatar';

export type NavSection =
  | 'inbox'
  | 'knowledge'
  | 'guardrails'
  | 'widget'
  | 'analytics'
  | 'team';

interface SidebarProps {
  tenants: Tenant[];
  activeTenant: Tenant;
  onSelectTenant: (tenantId: string) => void;
  onOpenNewTenant: () => void;
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  needsHumanCount: number;
  openCount: number;
  activeAgent: TeamMember | undefined;
  teamMembers: TeamMember[];
  onSwitchActiveAgent: (memberId: string) => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

export function Sidebar({
  tenants,
  activeTenant,
  onSelectTenant,
  onOpenNewTenant,
  activeSection,
  onSelectSection,
  needsHumanCount,
  openCount,
  activeAgent,
  teamMembers,
  onSwitchActiveAgent,
  darkMode,
  onToggleDarkMode,
}: SidebarProps) {
  const [tenantMenuOpen, setTenantMenuOpen] = useState(false);
  const [agentMenuOpen, setAgentMenuOpen] = useState(false);

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: typeof Inbox;
    count?: number;
    urgent?: boolean;
  }> = [
    {
      id: 'inbox',
      label: 'Inbox',
      icon: Inbox,
      count: needsHumanCount > 0 ? needsHumanCount : openCount,
      urgent: needsHumanCount > 0,
    },
    { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
    { id: 'guardrails', label: 'AI Guardrails', icon: ShieldCheck },
    { id: 'widget', label: 'Widget Studio', icon: MessageSquareCode },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
    { id: 'team', label: 'Team & Access', icon: Users },
  ];

  const creditPct = Math.min(
    100,
    Math.round((activeTenant.aiCreditsUsed / Math.max(1, activeTenant.aiCreditsLimit)) * 100)
  );

  return (
    <aside className="w-[248px] shrink-0 h-full flex flex-col border-r border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950 select-none">
      {/* Brand + Tenant Switcher */}
      <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 relative">
        <div className="flex items-center justify-between mb-3">
          <span className="font-display font-bold text-[15px] tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
            SupportPulse
          </span>
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setTenantMenuOpen((v) => !v)}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors text-left"
        >
          <div className="min-w-0 flex items-center gap-2">
            <div className="h-6 w-6 rounded-md bg-blue-600 text-white font-display font-semibold text-xs flex items-center justify-center shrink-0">
              {activeTenant.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {activeTenant.name}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {activeTenant.plan} · Isolated Tenant
              </div>
            </div>
          </div>
          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        </button>

        {tenantMenuOpen && (
          <div className="absolute left-4 right-4 top-[102px] z-30 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 shadow-lg py-1.5">
            <div className="px-3 py-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
              Tenant Workspaces
            </div>
            {tenants.map((t) => {
              const selected = t.id === activeTenant.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onSelectTenant(t.id);
                    setTenantMenuOpen(false);
                  }}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {t.name}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {t.domain}
                    </div>
                  </div>
                  {selected && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                </button>
              );
            })}
            <div className="my-1 border-t border-zinc-200 dark:border-zinc-800" />
            <button
              type="button"
              onClick={() => {
                setTenantMenuOpen(false);
                onOpenNewTenant();
              }}
              className="w-full px-3 py-2 flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Tenant Workspace
            </button>
          </div>
        )}
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-zinc-200/80 text-zinc-950 dark:bg-zinc-800 dark:text-white'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/40 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-900'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-blue-600 dark:text-blue-400' : 'text-zinc-400 dark:text-zinc-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className={`text-xs font-mono tabular-nums font-medium ${
                    item.urgent
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Metered AI Usage Summary */}
      <div className="px-4 py-3 border-t border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 mb-1.5">
          <span>AI Resolution Quota</span>
          <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
            {activeTenant.aiCreditsUsed.toLocaleString()} / {activeTenant.aiCreditsLimit.toLocaleString()}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
            style={{ width: `${creditPct}%` }}
          />
        </div>
      </div>

      {/* Active Operator Switcher */}
      {activeAgent && (
        <div className="p-3 border-t border-zinc-200 dark:border-zinc-800 relative">
          <button
            type="button"
            onClick={() => setAgentMenuOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-zinc-200/50 dark:hover:bg-zinc-900 transition-colors text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Avatar name={activeAgent.name} src={activeAgent.avatarUrl} size="sm" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  {activeAgent.name}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                  {activeAgent.role} · {activeAgent.availability}
                </div>
              </div>
            </div>
            <Building2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          </button>

          {agentMenuOpen && (
            <div className="absolute bottom-[62px] left-3 right-3 z-30 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 shadow-lg py-1.5">
              <div className="px-3 py-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                Act as Support Operator
              </div>
              {teamMembers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSwitchActiveAgent(m.id);
                    setAgentMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left text-xs hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {m.name}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {m.role} · {m.availability}
                    </div>
                  </div>
                  {m.id === activeAgent.id && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
