import { Badge } from '@/components/ui/badge';
import type { Tier } from '@/lib/missions/scoring';

const STYLES: Record<NonNullable<Tier> | 'none', { label: string; className: string }> = {
  1: {
    label: 'T1',
    className: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
  },
  2: {
    label: 'T2',
    className: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  },
  3: {
    label: 'T3',
    className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  },
  none: {
    label: '—',
    className: 'bg-muted text-muted-foreground',
  },
};

export function TierBadge({ tier }: { tier: Tier | null }) {
  const s = STYLES[tier ?? 'none'];
  return (
    <Badge variant="outline" className={s.className}>
      {s.label}
    </Badge>
  );
}
