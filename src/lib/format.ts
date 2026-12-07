import type { ConversationPriority, ConversationStatus, SentimentLevel } from '../types';

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatClockTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function statusLabel(status: ConversationStatus): string {
  switch (status) {
    case 'needs_human':
      return 'Needs Human';
    case 'ai_handling':
      return 'AI Handling';
    case 'human_handling':
      return 'Human Active';
    case 'resolved':
      return 'Resolved';
  }
}

export function statusColorClass(status: ConversationStatus): string {
  switch (status) {
    case 'needs_human':
      return 'text-amber-700 dark:text-amber-400';
    case 'ai_handling':
      return 'text-blue-700 dark:text-blue-400';
    case 'human_handling':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'resolved':
      return 'text-zinc-500 dark:text-zinc-400';
  }
}

export function priorityLabel(priority: ConversationPriority): string {
  switch (priority) {
    case 'urgent':
      return 'Urgent';
    case 'high':
      return 'High';
    case 'normal':
      return 'Normal';
    case 'low':
      return 'Low';
  }
}

export function priorityColorClass(priority: ConversationPriority): string {
  switch (priority) {
    case 'urgent':
      return 'text-red-600 dark:text-red-400';
    case 'high':
      return 'text-amber-700 dark:text-amber-400';
    case 'normal':
      return 'text-zinc-600 dark:text-zinc-400';
    case 'low':
      return 'text-zinc-400 dark:text-zinc-500';
  }
}

export function sentimentLabel(sentiment: SentimentLevel): string {
  switch (sentiment) {
    case 'positive':
      return 'Positive';
    case 'neutral':
      return 'Neutral';
    case 'frustrated':
      return 'Frustrated';
    case 'urgent':
      return 'Urgent';
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
