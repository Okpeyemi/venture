import { type NextRequest, NextResponse } from 'next/server';
import { paramsToFilters } from '@/lib/investors/filters';
import { listInvestors } from '@/lib/investors/query';

export async function GET(request: NextRequest) {
  const filters = paramsToFilters(request.nextUrl.searchParams);

  // Map needs all matching points; we cap at 25k for memory safety.
  const { rows } = await listInvestors(filters, { limit: 25000 });

  const features = rows
    .filter((r) => r.lat !== null && r.lng !== null)
    .map((r) => ({
      type: 'Feature' as const,
      id: r.id,
      properties: {
        id: r.id,
        name: r.name,
        type: r.type,
        city: r.city,
        country: r.country,
      },
      geometry: { type: 'Point' as const, coordinates: [r.lng, r.lat] },
    }));

  return NextResponse.json({ type: 'FeatureCollection', features });
}
