'use client';

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import type { ScoreBreakdown } from '@/lib/missions/scoring';

const COMPONENTS: Array<{
  key: keyof Omit<ScoreBreakdown, 'total'>;
  label: string;
  max: number;
  color: string;
}> = [
  { key: 'stage', label: 'Stage', max: 25, color: 'bg-blue-500' },
  { key: 'industry', label: 'Industry', max: 25, color: 'bg-violet-500' },
  { key: 'ticket', label: 'Ticket', max: 20, color: 'bg-amber-500' },
  { key: 'geo', label: 'Geo', max: 15, color: 'bg-emerald-500' },
  { key: 'semantic', label: 'Sémantique', max: 15, color: 'bg-rose-500' },
];

export function MatchScoreBar({ breakdown }: { breakdown: ScoreBreakdown }) {
  const total = breakdown.total;
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex items-center gap-2">
            <span className="w-8 text-right text-xs font-semibold tabular-nums">
              {Math.round(total)}
            </span>
            <div className="flex h-2 w-32 overflow-hidden rounded-full bg-muted">
              {COMPONENTS.map((c) => (
                <div
                  key={c.key}
                  className={c.color}
                  style={{ width: `${(breakdown[c.key] / 100) * 100}%` }}
                  aria-label={`${c.label} ${breakdown[c.key].toFixed(1)} / ${c.max}`}
                />
              ))}
            </div>
          </div>
        </TooltipTrigger>
        <TooltipContent side="right" className="space-y-1 text-xs">
          {COMPONENTS.map((c) => (
            <div key={c.key} className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">{c.label}</span>
              <span className="tabular-nums">
                {breakdown[c.key].toFixed(1)} / {c.max}
              </span>
            </div>
          ))}
          <div className="mt-1 flex items-center justify-between border-t pt-1 font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{breakdown.total.toFixed(1)} / 100</span>
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
