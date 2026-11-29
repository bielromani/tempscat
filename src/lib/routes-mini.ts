import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { allRoutes, type Route } from './routes';
import { allComarques } from './territory';
import { AMBITS, anchorSlug, zoneOf } from './zones';

/** El perfil i el traçat reduïts, de `scripts/19-routes-mini.ts`. */
export interface RouteMini {
  /** Trenta-tres altures de 0 a 40. */
  p: number[] | null;
  /** El traçat, en quarts d'unitat del mapa de comarques. */
  z: string;
  /** El traçat gruixut, en unitats del mapa. */
  m: string;
}

type Box = [number, number, number, number];
let cache: { routes: Record<string, RouteMini>; zones: Record<string, Box> } | null = null;

function load() {
  cache ??= JSON.parse(readFileSync(join(process.cwd(), 'data', 'build', 'routes-mini.json'), 'utf8')) as typeof cache;
  return cache!;
}

export function miniOf(slug: string): RouteMini | null {
  return load().routes[slug] ?? null;
}

export interface RouteZone {
  name: string;
  slug: string;
  /** Els codis de les comarques. */
  codes: string[];
  /** Els itineraris que hi comencen, per ordre alfabètic. */
  routes: Route[];
  /** El requadre, en unitats del mapa. */
  box: { x: number; y: number; w: number; h: number };
}

/** Les vuit zones. Un itinerari és a la de la comarca on comença. */
export function routeZones(): RouteZone[] {
  const nom = new Map(allComarques().map((c) => [c.codi, c.nom]));
  const all = allRoutes().routes;
  return AMBITS.map(([name]) => {
    const codes = [...nom].filter(([, n]) => zoneOf(AMBITS, n) === name).map(([c]) => c);
    const boxes = codes.map((c) => load().zones[c]).filter(Boolean);
    const x = Math.min(...boxes.map((b) => b[0]));
    const y = Math.min(...boxes.map((b) => b[1]));
    return {
      name,
      slug: anchorSlug(name),
      codes,
      routes: all.filter((r) => codes.includes(r.comarques[0])).sort((a, b) => a.name.localeCompare(b.name, 'ca')),
      box: { x, y, w: Math.max(...boxes.map((b) => b[2])) - x, h: Math.max(...boxes.map((b) => b[3])) - y },
    };
  });
}

export function routeZone(slug: string): RouteZone | undefined {
  return routeZones().find((z) => z.slug === slug);
}
