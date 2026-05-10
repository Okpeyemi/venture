'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Match = {
  id: string;
  name: string;
  type: string | null;
  city: string | null;
  country: string | null;
  description: string | null;
  similarity: number;
};

export default function SearchPage() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Match[]>([]);
  const [loading, setLoading] = useState(false);

  async function go() {
    if (q.trim().length < 2) return;
    setLoading(true);
    const res = await fetch('/api/investors/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ q, limit: 50 }),
    });
    const json = await res.json();
    setRows(json.rows ?? []);
    setLoading(false);
  }

  return (
    <div className="space-y-6">
      <nav className="flex gap-2 border-b">
        <Link
          href="/admin/investors"
          className="px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
        >
          Browser
        </Link>
        <Link
          href="/admin/investors/search"
          className="border-b-2 border-primary px-3 py-2 text-sm font-medium"
        >
          Recherche sémantique
        </Link>
      </nav>

      <div>
        <h1 className="text-2xl font-semibold">Recherche sémantique</h1>
        <p className="text-muted-foreground">Décris en langage naturel ce que tu cherches.</p>
      </div>

      <div className="flex gap-2">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
          placeholder="VC qui investit en climate seed Europe avec ticket 500k-2M€"
          className="flex-1"
        />
        <Button onClick={go} disabled={loading || q.trim().length < 2}>
          {loading ? 'Recherche…' : 'Chercher'}
        </Button>
      </div>

      <div className="space-y-2">
        {rows.map((r) => (
          <Link
            key={r.id}
            href={`/admin/investors/${r.id}`}
            className="block rounded-lg border bg-card p-4 transition hover:bg-muted/30"
          >
            <div className="flex items-baseline justify-between">
              <h3 className="font-semibold">{r.name}</h3>
              <span className="text-xs text-muted-foreground">
                {(r.similarity * 100).toFixed(1)}%
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {r.type ?? '—'} · {r.city ?? '—'}, {r.country ?? '—'}
            </p>
            {r.description && <p className="mt-1 line-clamp-2 text-sm">{r.description}</p>}
          </Link>
        ))}
      </div>
    </div>
  );
}
