import 'server-only';
import { sunTimes } from './astronomy';
import { routeHours, type Route, type RouteGeometry } from './routes';
import { LEVEL_RANK, type Warning } from './warning-stack';
import { forecastFor, localNowHour, localToday, warningsFor } from './weather';
import { locationById } from './territory';
import {
  ONE_DAY_HOURS, climb, costOf, daySpan, reversed, stagesOf, walkAt, walkTimes,
  type DaySpan, type Profile, type Walk, type Zone,
} from './route-walk';

/**
 * El temps d'un itinerari: la sortida triada, la millor de cada dia i, si és
 * massa llarg per a un dia, els trams.
 *
 * El càlcul és a `route-walk.ts`; aquí només s'hi porten les dades. Es llegeix
 * la predicció dels llocs que toquen a l'itinerari i de cap més: als llargs, en
 * comptes de tots els del traçat, dos per tram, el més alt i el més baix.
 */

export interface DayOption { day: string; walk: Walk }

export interface RoutePlan {
  reversed: boolean;
  profile: Profile;
  /** Una sortida d'un dia, o null si l'itinerari no hi cap. */
  walk: Walk | null;
  times: number[];
  /** La millor hora de cada dia, i quin dels dies és el millor de tots. */
  options: DayOption[];
  best: string | null;
  /** Si la sortida que s'ensenya l'ha triat qui mira la pàgina. */
  chosen: boolean;
  stages: { day: string; days: string[]; rows: Array<{ fromKm: number; toKm: number; lo: number; hi: number; place: string; span: DaySpan }> } | null;
  /** Els avisos oficials que toquen aquesta sortida, o aquell dia. */
  warnings: Warning[];
}

/** Fins a quin dia es proposa: més enllà no hi ha hores. */
const DAYS = 5;
/** Les hores de sortir que es poden triar. */
export const START_HOURS = Array.from({ length: 15 }, (_, i) => i + 5);

export async function zoneFor(id: string): Promise<Zone | null> {
  const loc = locationById(id);
  if (!loc || loc.altitud == null) return null;
  const f = await forecastFor(loc);
  if (!f) return null;
  return {
    altitud: loc.altitud,
    hourly: f.hourly,
    raw: f.rawTemps ?? f.hourly.map((h) => h.temperature),
    index: new Map(f.hourly.map((h, i) => [h.time.slice(0, 13), i])),
  };
}

const localIso = (d: Date) => d.toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', 'T').slice(0, 16);

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Els dies que es poden triar, avui inclòs. */
export function planDays(): string[] {
  const today = localToday();
  return Array.from({ length: DAYS }, (_, i) => addDays(today, i));
}

export async function routePlan(
  route: Route, geo: RouteGeometry, params: { sortida?: string; sentit?: string; dia?: string },
): Promise<RoutePlan | null> {
  if (!geo.profile || !geo.zones?.length || geo.profile.length < 4) return null;
  const inv = params.sentit === 'invers';
  const n = geo.profile.length;
  const profile = inv ? reversed(geo.profile) : geo.profile;

  const ids: string[] = [];
  let z = 0;
  for (let i = 0; i < n; i++) {
    while (z + 1 < geo.zones.length && geo.zones[z + 1][0] <= i) z++;
    ids.push(geo.zones[z][1]);
  }
  if (inv) ids.reverse();

  // Al revés es puja el que es baixava: en la proporció que diu el perfil.
  const up = climb(geo.profile);
  const ascent = route.ascentM != null && inv && up > 0
    ? (route.ascentM * climb(profile)) / up
    : route.ascentM;
  const times = walkTimes(profile, route.km, ascent);
  const days = planDays();
  const base = { reversed: inv, profile, times, options: [], best: null, chosen: false, walk: null, stages: null };

  const warningsOf = async (zoneIds: string[], from: string, to: string): Promise<Warning[]> => {
    const all = new Map<string, Warning>();
    for (const id of new Set(zoneIds)) {
      const loc = locationById(id);
      if (!loc) continue;
      for (const w of await warningsFor(loc)) {
        if (w.level !== 'verd' && localIso(new Date(w.onset)) <= to && localIso(new Date(w.expires)) >= from) all.set(w.id, w);
      }
    }
    return [...all.values()].sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
  };

  // ── Massa llarg per a un dia: per trams ──────────────────────────────────
  if (routeHours(route) > ONE_DAY_HOURS) {
    const stages = stagesOf(profile, times);
    const need = [...new Set(stages.flatMap((s) => [ids[s.lo], ids[s.hi]]))];
    const zones = new Map((await Promise.all(need.map(async (id) => [id, await zoneFor(id)] as const))));
    const day = days.includes(params.dia ?? '') ? params.dia! : days[new Date().getUTCHours() >= 10 ? 1 : 0];
    const rows = stages.flatMap((s) => {
      const lo = zones.get(ids[s.lo]);
      const hi = zones.get(ids[s.hi]);
      const span = lo && hi ? daySpan(lo, hi, profile[s.lo][1], profile[s.hi][1], day) : null;
      return span ? [{
        fromKm: profile[s.from][0] / 1000, toKm: profile[s.to][0] / 1000,
        lo: profile[s.lo][1], hi: profile[s.hi][1],
        place: locationById(ids[s.from])?.nom ?? '', span,
      }] : [];
    });
    return rows.length
      ? { ...base, stages: { day, days, rows }, warnings: await warningsOf(ids, `${day}T00:00`, `${day}T23:59`) }
      : null;
  }

  // ── Una sortida d'un dia ─────────────────────────────────────────────────
  const uniq = [...new Set(ids)];
  const zones = new Map(await Promise.all(uniq.map(async (id) => [id, await zoneFor(id)] as const)));
  const zoneOf = (i: number) => zones.get(ids[i]) ?? null;

  const light = new Map<string, [string, string] | null>();
  const start0 = geo.points?.[0] ?? [route.start.lat, route.start.lon];
  const isDark = (iso: string) => {
    const day = iso.slice(0, 10);
    let l = light.get(day);
    if (l === undefined) {
      const s = sunTimes(new Date(`${day}T12:00:00Z`), start0[0], start0[1]);
      // Mitja hora de claror abans i després del sol.
      l = s.sunrise && s.sunset
        ? [localIso(new Date(+s.sunrise - 1_800_000)), localIso(new Date(+s.sunset + 1_800_000))]
        : null;
      light.set(day, l);
    }
    return l != null && (iso < l[0] || iso > l[1]);
  };
  const walk = (start: string) => walkAt(profile, times, zoneOf, start, isDark);

  const now = localNowHour();
  const official = await warningsOf(uniq, now, `${addDays(now.slice(0, 10), DAYS)}T23:59`);
  const touching = (w: Walk) => official.filter((o) => localIso(new Date(o.onset)) <= w.end && localIso(new Date(o.expires)) >= w.start);

  const options: DayOption[] = [];
  let best: { start: string; cost: number; walk: Walk } | null = null;
  days.forEach((day, daysAhead) => {
    let top: { cost: number; walk: Walk } | null = null;
    for (const h of START_HOURS) {
      const start = `${day}T${String(h).padStart(2, '0')}:00`;
      if (start.slice(0, 13) <= now || isDark(start)) continue;
      const w = walk(start);
      if (!w) continue;
      const level = Math.max(0, ...touching(w).map((o) => LEVEL_RANK[o.level]));
      const cost = costOf(w, { warning: level, daysAhead });
      if (!top || cost < top.cost) top = { cost, walk: w };
    }
    const t = top as { cost: number; walk: Walk } | null;
    if (!t) return;
    // Un dia que ja no dona per acabar amb claror no és una opció.
    if (t.walk.dark && daysAhead === 0) return;
    options.push({ day, walk: t.walk });
    if (!best || t.cost < best.cost) best = { start: t.walk.start, cost: t.cost, walk: t.walk };
  });

  const asked = /^\d{4}-\d{2}-\d{2}T(0[5-9]|1\d)$/.test(params.sortida ?? '') && days.includes(params.sortida!.slice(0, 10))
    ? walk(`${params.sortida}:00`)
    : null;
  const b = best as { start: string; walk: Walk } | null;
  const shown = asked ?? b?.walk ?? null;
  if (!shown) return null;
  return {
    ...base, walk: shown, chosen: asked != null, options, best: b?.start ?? null, warnings: touching(shown),
  };
}
