import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Els cims, de `scripts/18-cims.ts`. Noms, altituds i coordenades de Wikidata (CC0). */
export interface Cim {
  slug: string;
  nom: string;
  /** Amb l'article: «el Puigmal». Per a «al», «del» i companyia. */
  full: string;
  alt: number;
  lat: number;
  lon: number;
  comarca: string;
  /** El lloc que en fa la predicció. */
  zone: string;
  qid: string;
  /** Els itineraris que hi passen a menys de 300 m. */
  routes: string[];
}

let cache: Cim[] | null = null;

export function allCims(): Cim[] {
  cache ??= (JSON.parse(readFileSync(join(process.cwd(), 'data', 'build', 'cims.json'), 'utf8')) as { cims: Cim[] }).cims;
  return cache;
}

export interface Silueta {
  /** Des d'on es mira: «S», «SO»… */
  from: string;
  /** La carena del cim i la del fons, d'esquerra a dreta: vuit quilòmetres. */
  near: number[];
  far: number[];
}

let sky: Record<string, Silueta> | null = null;

export function siluetaOf(slug: string): Silueta | null {
  sky ??= JSON.parse(readFileSync(join(process.cwd(), 'data', 'build', 'cims-siluetes.json'), 'utf8')) as Record<string, Silueta>;
  return sky[slug] ?? null;
}

export function cimBySlug(slug: string): Cim | undefined {
  return allCims().find((c) => c.slug === slug);
}

/** Els cims que un itinerari toca. */
export function cimsOfRoute(slug: string): Cim[] {
  return allCims().filter((c) => c.routes.includes(slug));
}

/** Els més propers, per enllaçar-los. */
export function cimsNear(c: Cim, n = 6, maxKm = 25): Array<{ cim: Cim; km: number }> {
  const k = Math.cos((c.lat * Math.PI) / 180);
  return allCims()
    .filter((x) => x.slug !== c.slug)
    .map((cim) => ({ cim, km: Math.hypot((cim.lat - c.lat) * 111.2, (cim.lon - c.lon) * 111.2 * k) }))
    .filter((x) => x.km <= maxKm)
    .sort((a, b) => a.km - b.km)
    .slice(0, n);
}
