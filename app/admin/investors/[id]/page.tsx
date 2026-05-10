import Link from 'next/link';
import { notFound } from 'next/navigation';
import { adminSupabase } from '@/lib/supabase/admin';

type InvestorChange = {
  id: string;
  changed_at: string;
  change_type: 'created' | 'updated';
  diff: Record<string, unknown>;
};

export default async function InvestorDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // biome-ignore lint/suspicious/noExplicitAny: untyped supabase client
  const sb = adminSupabase() as any;

  const { data: investor } = await sb.from('investors').select('*').eq('id', id).maybeSingle();
  if (!investor) notFound();
  const inv = investor as Record<string, unknown>;

  const { data: history } = await sb
    .from('investor_changes')
    .select('id, changed_at, change_type, diff')
    .eq('investor_id', id)
    .order('changed_at', { ascending: false })
    .limit(20);
  const changes = (history ?? []) as InvestorChange[];

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/admin/investors"
          className="text-xs text-muted-foreground hover:text-foreground"
        >
          ← Investors
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{inv.name as string}</h1>
        <p className="text-muted-foreground">
          {(inv.type as string) ?? '—'} · {(inv.city as string) ?? '—'},{' '}
          {(inv.country as string) ?? '—'}
        </p>
      </div>

      <Section title="Description">
        <p className="text-sm">{(inv.description as string) ?? '—'}</p>
      </Section>

      <div className="grid grid-cols-2 gap-4">
        <Section title="Stages">
          <Chips items={inv.stages as string[]} />
        </Section>
        <Section title="Industries">
          <Chips items={inv.industry_focus as string[]} />
        </Section>
        <Section title="Géo">
          <Chips items={inv.geo_focus as string[]} />
        </Section>
        <Section title="Ticket €">
          <p className="text-sm">
            {fmt(inv.min_ticket_eur as number | null)}–{fmt(inv.max_ticket_eur as number | null)}
          </p>
        </Section>
      </div>

      <Section title="Portfolio">
        <Chips items={inv.portfolio as string[]} />
      </Section>

      <Section title="Contact">
        <ul className="space-y-1 text-sm">
          {!!inv.website && (
            <li>
              🌐{' '}
              <a
                href={inv.website as string}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                {inv.website as string}
              </a>
            </li>
          )}
          {!!inv.linkedin && (
            <li>
              💼{' '}
              <a
                href={inv.linkedin as string}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                LinkedIn
              </a>
            </li>
          )}
          {!!inv.contact_email && <li>✉️ {inv.contact_email as string}</li>}
          {!!inv.contact_phone && <li>📞 {inv.contact_phone as string}</li>}
        </ul>
      </Section>

      <Section title={`Historique (${changes.length})`}>
        <ul className="space-y-2 text-xs">
          {changes.map((c) => (
            <li key={c.id} className="flex items-baseline gap-2">
              <span className={c.change_type === 'created' ? 'text-emerald-600' : 'text-amber-600'}>
                {c.change_type}
              </span>
              <span className="text-muted-foreground">
                {new Date(c.changed_at).toLocaleString('fr-FR')}
              </span>
              <code className="text-[10px] text-muted-foreground">
                {Object.keys(c.diff).join(', ').slice(0, 80)}
              </code>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Chips({ items }: { items: string[] | null | undefined }) {
  if (!items || items.length === 0) return <p className="text-sm text-muted-foreground">—</p>;
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((i) => (
        <span key={i} className="rounded-full bg-muted px-2 py-0.5 text-xs">
          {i}
        </span>
      ))}
    </div>
  );
}

function fmt(n: number | null): string {
  if (n === null) return '—';
  return `${(n / 1000).toFixed(0)}k`;
}
