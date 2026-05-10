import { readFileSync } from 'node:fs';
import path from 'node:path';

export type CityRecord = {
  country: string; // ISO2
  name: string;    // lowercased
  lat: number;
  lng: number;
  population: number;
};

let cache: Map<string, CityRecord[]> | null = null;

/**
 * Loads cities500.min.tsv into a Map keyed by `${ISO2}:${name_lower}` → records.
 * (Multiple cities can share a name within a country; we keep all and pick the
 * most populated at lookup time.)
 *
 * Lazy + cached for the life of the process. Memory footprint ~30 MB resident.
 */
export function loadCities(): Map<string, CityRecord[]> {
  if (cache) return cache;

  const file = path.join(process.cwd(), 'lib/importer/geo/data/cities500.min.tsv');
  const text = readFileSync(file, 'utf8');
  const map = new Map<string, CityRecord[]>();

  for (const line of text.split('\n')) {
    if (!line) continue;
    const [country, name, lat, lng, pop] = line.split('\t');
    if (!country || !name || !lat || !lng) continue;
    const key = `${country}:${name}`;
    const rec: CityRecord = {
      country,
      name,
      lat: Number(lat),
      lng: Number(lng),
      population: Number(pop) || 0,
    };
    const existing = map.get(key);
    if (existing) existing.push(rec);
    else map.set(key, [rec]);
  }

  cache = map;
  return map;
}

/** Test helper — clears the in-memory cache. */
export function _resetCitiesCache(): void {
  cache = null;
}
