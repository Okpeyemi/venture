import { loadCities } from './cities500';
import { countryCentroid } from './countries-centroids';

export type LatLng = { lat: number; lng: number };

/**
 * Resolve (city, ISO2 country) to (lat, lng).
 * 1. Exact city + country match in cities500 → most populated record.
 * 2. Country centroid with deterministic per-input jitter (avoids pin stacking).
 * 3. null if nothing works.
 */
export function geocode(city: string | null | undefined, iso2: string | null): LatLng | null {
  const country = iso2?.toUpperCase() ?? null;

  if (city && country) {
    const map = loadCities();
    const key = `${country}:${city.toLowerCase().trim()}`;
    const matches = map.get(key);
    if (matches && matches.length > 0) {
      const best = matches.reduce((a, b) => (a.population >= b.population ? a : b));
      return { lat: best.lat, lng: best.lng };
    }
  }

  const centroid = countryCentroid(country);
  if (!centroid) return null;

  // Deterministic small jitter so pins don't stack on the same point.
  const seed = (city ?? '') + (country ?? '');
  const hash = simpleHash(seed);
  const dLat = ((hash & 0xff) / 255 - 0.5) * 0.5;        // ±0.25°
  const dLng = (((hash >> 8) & 0xff) / 255 - 0.5) * 0.5; // ±0.25°
  return { lat: centroid[0] + dLat, lng: centroid[1] + dLng };
}

function simpleHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
