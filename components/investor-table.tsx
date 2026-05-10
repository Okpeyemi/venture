'use client';

import Link from 'next/link';
import type { InvestorListItem } from '@/lib/investors/query';

export function InvestorTable({ rows }: { rows: InvestorListItem[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="border-b bg-muted/30 text-left text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-3 py-2">Investor</th>
            <th className="px-3 py-2">Type</th>
            <th className="px-3 py-2">City</th>
            <th className="px-3 py-2">Country</th>
            <th className="px-3 py-2">Stages</th>
            <th className="px-3 py-2 text-right">Ticket €</th>
            <th className="px-3 py-2">
              <span className="sr-only">Action</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t hover:bg-muted/20">
              <td className="px-3 py-2 font-medium">{r.name}</td>
              <td className="px-3 py-2 text-muted-foreground">{r.type ?? '—'}</td>
              <td className="px-3 py-2 text-muted-foreground">{r.city ?? '—'}</td>
              <td className="px-3 py-2 text-muted-foreground">{r.country ?? '—'}</td>
              <td className="px-3 py-2 text-xs text-muted-foreground">
                {r.stages.slice(0, 3).join(', ')}
                {r.stages.length > 3 ? '…' : ''}
              </td>
              <td className="px-3 py-2 text-right text-muted-foreground">
                {r.min_ticket_eur ? `${(r.min_ticket_eur / 1000).toFixed(0)}k` : '—'}
                {r.max_ticket_eur ? `–${(r.max_ticket_eur / 1000).toFixed(0)}k` : ''}
              </td>
              <td className="px-3 py-2 text-right">
                <Link
                  href={`/admin/investors/${r.id}`}
                  className="text-xs text-primary hover:underline"
                >
                  Voir →
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
