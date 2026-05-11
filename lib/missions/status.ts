import type { MissionStatus } from './schema';

export const STATUS_LABEL: Record<MissionStatus, string> = {
  draft: 'Brouillon',
  targeting: 'Ciblage',
  shortlisted: 'Shortlistée',
  published: 'Publiée',
  archived: 'Archivée',
};

export const STATUS_COLOR: Record<MissionStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  targeting: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  shortlisted: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  published: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  archived: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
};

// Allowed manual transitions (consultant clicks the dropdown).
const TRANSITIONS: Record<MissionStatus, MissionStatus[]> = {
  draft: ['draft', 'targeting', 'archived'],
  targeting: ['targeting', 'draft', 'shortlisted', 'archived'],
  shortlisted: ['shortlisted', 'targeting', 'published', 'archived'],
  published: ['published', 'shortlisted', 'archived'],
  archived: ['archived', 'draft'],
};

export function canTransition(from: MissionStatus, to: MissionStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: MissionStatus): MissionStatus[] {
  return TRANSITIONS[from];
}
