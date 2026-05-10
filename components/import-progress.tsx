'use client';

import { useEffect, useState } from 'react';

type Event =
  | { type: 'started'; filename: string; batchId: string }
  | { type: 'parse-progress'; rowsParsed: number }
  | {
      type: 'upsert-progress';
      processed: number;
      total: number;
      stats: { inserted: number; updated: number; skipped: number };
    }
  | { type: 'embed-progress'; done: number; total: number; failed: number }
  | {
      type: 'finished';
      stats: { inserted: number; updated: number; skipped: number };
      embedded: number;
      durationMs: number;
    }
  | { type: 'error'; message: string };

export function ImportProgress({ jobId, onDone }: { jobId: string; onDone: () => void }) {
  const [events, setEvents] = useState<Event[]>([]);
  const [, setDone] = useState(false);

  useEffect(() => {
    const es = new EventSource(`/api/import/${jobId}/progress`);
    es.onmessage = (e) => {
      const evt = JSON.parse(e.data) as Event;
      setEvents((prev) => [...prev, evt]);
      if (evt.type === 'finished' || evt.type === 'error') {
        setDone(true);
        es.close();
        onDone();
      }
    };
    es.onerror = () => {
      es.close();
      setDone(true);
      onDone();
    };
    return () => es.close();
  }, [jobId, onDone]);

  const parse = events.find((e) => e.type === 'parse-progress') as
    | Extract<Event, { type: 'parse-progress' }>
    | undefined;
  const upsert = [...events].reverse().find((e) => e.type === 'upsert-progress') as
    | Extract<Event, { type: 'upsert-progress' }>
    | undefined;
  const embed = [...events].reverse().find((e) => e.type === 'embed-progress') as
    | Extract<Event, { type: 'embed-progress' }>
    | undefined;
  const finished = events.find((e) => e.type === 'finished') as
    | Extract<Event, { type: 'finished' }>
    | undefined;
  const error = events.find((e) => e.type === 'error') as
    | Extract<Event, { type: 'error' }>
    | undefined;

  return (
    <div className="space-y-3 rounded-lg border bg-card p-4 text-sm">
      <ProgressLine label="Parse" done={parse?.rowsParsed ?? 0} total={parse?.rowsParsed ?? 0} />
      <ProgressLine
        label="Upsert"
        done={upsert?.processed ?? 0}
        total={upsert?.total ?? 0}
        extra={
          upsert
            ? `ins ${upsert.stats.inserted} · upd ${upsert.stats.updated} · skip ${upsert.stats.skipped}`
            : ''
        }
      />
      <ProgressLine
        label="Embed"
        done={embed?.done ?? 0}
        total={embed?.total ?? 0}
        extra={embed ? `failed ${embed.failed}` : ''}
      />
      {finished && (
        <p className="text-emerald-600">
          ✓ Terminé en {(finished.durationMs / 1000).toFixed(1)}s · {finished.embedded} embeddings
        </p>
      )}
      {error && <p className="text-destructive">✗ {error.message}</p>}
    </div>
  );
}

function ProgressLine({
  label,
  done,
  total,
  extra,
}: {
  label: string;
  done: number;
  total: number;
  extra?: string;
}) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between">
        <span className="font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">
          {done.toLocaleString()}
          {total > 0 ? ` / ${total.toLocaleString()}` : ''}
          {extra && ` · ${extra}`}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
