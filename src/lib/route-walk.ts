import type { HourlyPoint } from './forecast-types.ts';
import { liftTemp } from './lift-temp.ts';

/**
 * El temps d'un itinerari, caminant-lo: a cada punt, el de l'hora en què s'hi
 * passa i a l'altitud que té.
 *
 * ## Què es porta al punt i què no
 *
 * La temperatura, amb la isozero (`lift-temp.ts`). La pluja i el vent són els
 * del lloc de predicció d'aquell tros: una ratxa de la vall no es pot pujar a
 * una carena amb una fórmula, i qui l'ensenya ho ha de dir.
 *
 * ## El ritme
 *
 * La regla de Naismith tram a tram: les pujades alenteixen on són i no
 * repartides. Si OpenStreetMap porta el desnivell, el total és el de la seva
 * xifra —el que diu la fitxa— i el perfil només diu on cau.
 *
 * La seva cadena d'imports acaba en fitxers que no importen res: la carreguen
 * la pàgina i les proves.
 */

const KMH = 4.5;
const ASCENT_M_PER_H = 600;

/** Per sobre d'això no és una sortida d'un dia, i es dona per trams. */
export const ONE_DAY_HOURS = 10;

export type Profile = Array<[number, number]>;

/** El perfil girat: es comença pel final. */
export function reversed(profile: Profile): Profile {
  const total = profile[profile.length - 1][0];
  return profile.map(([m, a]) => [total - m, a] as [number, number]).reverse();
}

export function climb(profile: Profile): number {
  let up = 0;
  for (let i = 1; i < profile.length; i++) up += Math.max(0, profile[i][1] - profile[i - 1][1]);
  return up;
}

/** Hores des de la sortida a cada punt del perfil. `ascent` és el que es publica, si n'hi ha. */
export function walkTimes(profile: Profile, km: number, ascent: number | null): number[] {
  const total = km / KMH + (ascent ?? climb(profile)) / ASCENT_M_PER_H;
  const out = [0];
  for (let i = 1; i < profile.length; i++) {
    const [m0, a0] = profile[i - 1];
    const [m1, a1] = profile[i];
    out.push(out[i - 1] + (m1 - m0) / 1000 / KMH + Math.max(0, a1 - a0) / ASCENT_M_PER_H);
  }
  const sum = out[out.length - 1];
  return out.map((h) => (sum > 0 ? (h * total) / sum : 0));
}

/** La sèrie del lloc que dona la predicció d'un tros. */
export interface Zone {
  altitud: number;
  /** `AAAA-MM-DDThh` → posició dins de `hourly`. */
  index: Map<string, number>;
  hourly: HourlyPoint[];
  /** La temperatura del model abans de corregir-la amb les estacions. */
  raw: Array<number | null>;
}

export interface Moment {
  /** Hora local, `AAAA-MM-DDThh:mm`. */
  at: string;
  km: number;
  alt: number;
  t: number | null;
  mm: number;
  prob: number | null;
  code: number | null;
  isDay: boolean;
  /** La ratxa del lloc de predicció, m/s: de la zona, no de la carena. */
  gust: number | null;
  windDir: number | null;
  /** Per sobre d'aquesta cota, el que cau és neu. */
  snowLevel: number | null;
}

/** `AAAA-MM-DDThh:mm` més unes hores, comptant les de Madrid com si fossin UTC. */
export function addHours(iso: string, h: number): string {
  return new Date(Date.parse(`${iso.slice(0, 16)}:00Z`) + Math.round(h * 60) * 60_000)
    .toISOString().slice(0, 16);
}

export function weatherAt(zone: Zone, at: string, alt: number, km: number): Moment | null {
  const i = zone.index.get(at.slice(0, 13));
  if (i == null) return null;
  const h = zone.hourly[i];
  const n = zone.hourly[i + 1];
  const f = Number(at.slice(14, 16)) / 60;
  const mix = (a: number | null, b: number | null | undefined) => (a != null && b != null ? a + (b - a) * f : a);
  const fl = mix(h.freezingLevel, n?.freezingLevel);
  return {
    at, km, alt,
    t: liftTemp(mix(h.temperature, n?.temperature), zone.altitud, alt, fl, mix(zone.raw[i], zone.raw[i + 1])),
    mm: h.precipitation ?? 0,
    prob: h.precipProbability,
    code: h.weatherCode,
    isDay: h.isDay,
    gust: h.windGust,
    windDir: h.windDirection,
    // Com a `snowLevelFrom`: la neu arriba uns 250 m per sota de la isozero.
    snowLevel: fl != null ? Math.max(0, Math.round((fl - 250) / 50) * 50) : null,
  };
}

export interface Walk {
  start: string;
  end: string;
  hours: number;
  /** Cada punt del perfil. */
  points: Moment[];
  coldest: Moment | null;
  warmest: Moment | null;
  /** Mil·límetres que cauen mentre es camina, cada hora pel tros que s'hi passa. */
  mm: number;
  maxProb: number;
  /** El primer punt on el model hi posa pluja. */
  firstRain: Moment | null;
  /** El primer punt on el que cau és neu. */
  firstSnow: Moment | null;
  storm: Moment | null;
  gust: Moment | null;
  /** El primer punt al qual s'arriba de nit. */
  dark: Moment | null;
}

/** Pluja que compta: la mateixa dècima que fa servir la resta del web. */
const WET_MM = 0.1;
/** A partir d'aquest codi WMO hi ha tempesta. */
const STORM = 95;

export function walkAt(
  profile: Profile, times: number[], zoneOf: (i: number) => Zone | null, start: string,
  isDark: (iso: string) => boolean,
): Walk | null {
  const points: Moment[] = [];
  for (let i = 0; i < profile.length; i++) {
    const z = zoneOf(i);
    const p = z && weatherAt(z, addHours(start, times[i]), profile[i][1], profile[i][0] / 1000);
    if (!p) return null;
    points.push(p);
  }
  const hours = times[times.length - 1];
  const w: Walk = {
    start, end: addHours(start, hours), hours, points,
    coldest: null, warmest: null, mm: 0, maxProb: 0,
    firstRain: null, firstSnow: null, storm: null, gust: null, dark: null,
  };
  points.forEach((p, i) => {
    if (p.t != null) {
      if (!w.coldest || p.t < w.coldest.t!) w.coldest = p;
      if (!w.warmest || p.t > w.warmest.t!) w.warmest = p;
    }
    if (i > 0) w.mm += p.mm * (times[i] - times[i - 1]);
    w.maxProb = Math.max(w.maxProb, p.prob ?? 0);
    if (p.mm >= WET_MM) {
      w.firstRain ??= p;
      if (p.snowLevel != null && p.alt >= p.snowLevel) w.firstSnow ??= p;
    }
    if (p.code != null && p.code >= STORM) w.storm ??= p;
    if (p.gust != null && (!w.gust || p.gust > w.gust.gust!)) w.gust = p;
    if (isDark(p.at)) w.dark ??= p;
  });
  w.mm = Math.round(w.mm * 10) / 10;
  return w;
}

/**
 * Com de dolenta és una sortida, en «graus d'incomoditat». Només serveix per
 * ordenar-les i no s'ensenya enlloc. La pluja, la tempesta, un avís i acabar
 * de nit pesen molt més que uns quants graus.
 */
export function costOf(w: Walk, opts: { warning: number; daysAhead: number }): number {
  const gustKmh = (w.gust?.gust ?? 0) * 3.6;
  return Math.min(w.mm, 15) * 3
    + (w.firstRain ? 3 : 0)
    + w.maxProb * 0.06
    + (w.firstSnow ? 8 : 0)
    + (w.storm ? 25 : 0)
    // 1 groc, 2 taronja, 3 vermell.
    + [0, 6, 25, 80][opts.warning]
    + (w.dark ? 30 : 0)
    + Math.max(0, gustKmh - 45) * 0.3
    + Math.max(0, -(w.coldest?.t ?? 0)) * 0.8
    + Math.max(0, 8 - (w.warmest?.t ?? 8)) * 0.4
    + Math.max(0, (w.warmest?.t ?? 0) - 25) * 1.5
    // A igualtat, abans: la predicció de demà encerta més que la de dijous.
    + opts.daysAhead * 0.4
    // I sortir abans de les vuit, només si compensa.
    + Math.max(0, 8 - Number(w.start.slice(11, 13))) * 0.7;
}

/** Les files de la taula: la sortida, cada `every` hores de caminar i l'arribada. */
export function ticks(w: Walk, times: number[], every: number): Moment[] {
  const out: Moment[] = [];
  for (let h = 0; h < w.hours - every / 2; h += every) {
    const i = times.findIndex((x) => x >= h - 1e-6);
    out.push(w.points[i < 0 ? times.length - 1 : i]);
  }
  out.push(w.points[w.points.length - 1]);
  return out;
}

/** Els trams d'un itinerari de més d'un dia: unes set hores de caminar cada un. */
export function stagesOf(profile: Profile, times: number[]): Array<{ from: number; to: number; lo: number; hi: number }> {
  const total = times[times.length - 1];
  const n = Math.max(2, Math.round(total / 7));
  const out: Array<{ from: number; to: number; lo: number; hi: number }> = [];
  let from = 0;
  for (let k = 1; k <= n && from < profile.length - 1; k++) {
    const found = k === n ? -1 : times.findIndex((x) => x >= (total * k) / n);
    const to = found < 0 ? profile.length - 1 : Math.max(found, from + 1);
    let lo = from;
    let hi = from;
    for (let i = from; i <= to; i++) {
      if (profile[i][1] < profile[lo][1]) lo = i;
      if (profile[i][1] > profile[hi][1]) hi = i;
    }
    out.push({ from, to, lo, hi });
    from = to;
  }
  return out;
}

export interface DaySpan {
  /** La més baixa i la més alta, entre el punt més alt i el més baix. */
  min: number | null;
  max: number | null;
  mm: number;
  prob: number;
  gust: number | null;
  code: number | null;
  /** Des de quina cota el que cau és neu, si en cau per sota del punt més alt. */
  snowFrom: number | null;
}

/** El dia d'un tram, de les vuit a les vuit: el que hi trobarà qui hi camini. */
export function daySpan(low: Zone, high: Zone, loM: number, hiM: number, day: string): DaySpan | null {
  const out: DaySpan = { min: null, max: null, mm: 0, prob: 0, gust: null, code: null, snowFrom: null };
  let seen = 0;
  let worst = 0;
  for (let h = 8; h < 20; h++) {
    const at = `${day}T${String(h).padStart(2, '0')}:00`;
    const a = weatherAt(low, at, loM, 0);
    const b = weatherAt(high, at, hiM, 0);
    if (!a || !b) continue;
    seen++;
    for (const t of [a.t, b.t]) {
      if (t == null) continue;
      out.min = out.min == null ? t : Math.min(out.min, t);
      out.max = out.max == null ? t : Math.max(out.max, t);
    }
    const wet = b.mm >= a.mm ? b : a;
    out.mm += wet.mm;
    out.prob = Math.max(out.prob, a.prob ?? 0, b.prob ?? 0);
    for (const g of [a.gust, b.gust]) if (g != null) out.gust = Math.max(out.gust ?? 0, g);
    // El cel del migdia o, si plou, el de l'hora amb més pluja.
    if (worst === 0 && (h === 13 || out.code == null)) out.code = b.code;
    if (wet.mm >= WET_MM) {
      if (wet.mm > worst) { worst = wet.mm; out.code = wet.code; }
      const s = b.snowLevel;
      if (s != null && s < hiM) out.snowFrom = out.snowFrom == null ? s : Math.min(out.snowFrom, s);
    }
  }
  // Mig dia no és un dia: el darrer de la sèrie s'acaba a mitja tarda.
  if (seen < 10) return null;
  out.mm = Math.round(out.mm * 10) / 10;
  return out;
}
