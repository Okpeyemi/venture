import Link from 'next/link';
import { InvestorFiltersBar } from '@/components/investor-filters';
import { InvestorMap } from '@/components/investor-map';
import { InvestorTable } from '@/components/investor-table';
import { paramsToFilters } from '@/lib/investors/filters';
import { listInvestors } from '@/lib/investors/query';

export const dynamic = 'force-dynamic';

export default async function InvestorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[]>>;
}) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (Array.isArray(v)) {
      for (const x of v) params.append(k, x);
    } else if (v) {
      params.set(k, v);
    }
  }
  const filters = paramsToFilters(params);

  const { rows, total } = await listInvestors(filters, { limit: 200 });
  const geojsonUrl = `/api/investors/geojson?${params.toString()}`;

  return (
    <div className="space-y-6">
      <nav className="flex gap-2 border-b">
        <Link
          href="/admin/investors"
          className="border-b-2 border-primary px-3 py-2 text-sm font-medium"
        >
          Browser
        </Link>
        <Link
          href="/admin/investors/search"
          className="px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
        >
          Recherche sémantique
        </Link>
      </nav>

      <div className="flex items-baseline justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Investors</h1>
          <p className="text-muted-foreground">
            {total.toLocaleString()} fonds correspondent aux filtres.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr]">
        <InvestorFiltersBar />
        <div className="space-y-6">
          <div className="h-[400px] overflow-hidden rounded-lg border">
            <InvestorMap geojsonUrl={geojsonUrl} className="h-full w-full" />
          </div>
          <InvestorTable rows={rows} />
          {total > rows.length && (
            <p className="text-center text-xs text-muted-foreground">
              Affichage des 200 premiers résultats sur {total.toLocaleString()}. Affine les filtres
              pour réduire.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
