import 'server-only';
import { snapshot } from './cache-store';
import type { Location } from './territory';
import type { Lang } from './lang';
import { deName, num, placeName } from './format';

/**
 * Embalses, aforos de río y estado de sequía.
 *
 * Todo sale de la Agència Catalana de l'Aigua y todo cubre **solo las conques
 * internes**. El Segre y el Ebro son de la Confederación Hidrográfica del Ebro y
 * no están: un lector de Lleida no verá su embalse, y la página lo dice en vez
 * de dejar el hueco sin explicar.
 */

export interface Reservoir {
  code: string;
  name: string;
  basin: string;
  lat: number;
  lon: number;
  pct: number | null;
  volumeHm3: number | null;
  levelM: number | null;
  pct30d: number | null;
  at: string;
  /** El mateix dia de l'any, des del 2000. Sense deu anys de sèrie, null. */
  sameDay?: SameDay | null;
}

/**
 * El percentatge d'avui contra el del mateix dia de cada any des del 2000, de la
 * sèrie diària de l'ACA. `lower` és quants d'aquells anys n'hi havia menys.
 */
export interface SameDay {
  md: string;
  since: number;
  years: number;
  lower: number;
  driest: { year: number; pct: number };
  fullest: { year: number; pct: number };
}

/**
 * La frase: «més aigua que en 19 dels 26 anys des de 2000 per aquestes dates»,
 * i l'any que fa de contrapès —el més sec si n'hi ha més, el més ple si n'hi ha
 * menys—, perquè «19 de 26» sol no diu si la diferència és d'un punt o de setanta.
 */
export function sameDayText(s: SameDay, lang: Lang): { rank: string; extreme: string } {
  const t = (ca: string, es: string) => (lang === 'es' ? es : ca);
  const more = s.lower >= s.years / 2;
  const rank = s.lower === s.years
    ? t(`És el nivell més alt d'aquestes dates des de ${s.since}`,
      `Es el nivel más alto de estas fechas desde ${s.since}`)
    : s.lower === 0
      ? t(`És el nivell més baix d'aquestes dates des de ${s.since}`,
        `Es el nivel más bajo de estas fechas desde ${s.since}`)
      : more
        ? t(`Hi ha més aigua que en ${s.lower} dels ${s.years} anys des de ${s.since} per aquestes dates`,
          `Hay más agua que en ${s.lower} de los ${s.years} años desde ${s.since} por estas fechas`)
        : t(`Hi ha menys aigua que en ${s.years - s.lower} dels ${s.years} anys des de ${s.since} per aquestes dates`,
          `Hay menos agua que en ${s.years - s.lower} de los ${s.years} años desde ${s.since} por estas fechas`);
  // Amb un rècord, el que diu alguna cosa és el rècord d'abans, no l'altre extrem.
  const record = s.lower === 0 || s.lower === s.years;
  const e = record ? (s.lower === 0 ? s.driest : s.fullest) : more ? s.driest : s.fullest;
  const pct = num(e.pct, 1);
  const extreme = record
    ? t(`Fins ara ho era el del ${e.year}, amb un ${pct} %.`, `Hasta ahora lo era el de ${e.year}, con un ${pct} %.`)
    : t(`El ${e.year}, el mateix dia, era al ${pct} %.`, `En ${e.year}, el mismo día, estaba al ${pct} %.`);
  return { rank, extreme };
}

export interface RiverGauge {
  code: string;
  name: string;
  basin: string;
  subbasin: string;
  lat: number;
  lon: number;
  flow: number | null;
  levelM: number | null;
  at: string;
}

export interface DroughtEntry {
  unit: string;
  hydro: string;
  rain: string;
  since: string;
}

interface WaterData {
  reservoirs: Reservoir[];
  total?: { pct: number; volumeHm3: number; capacityHm3: number; sameDay: SameDay | null } | null;
  rivers: RiverGauge[];
  drought: {
    byMunicipality: Record<string, DroughtEntry>;
    lastChange: string | null;
    counts: Record<string, number>;
  };
}

export async function reservoirs(): Promise<{ list: Reservoir[]; total: SameDay | null; source: string; at: string | null } | null> {
  const snap = await snapshot<WaterData>('water');
  return snap
    ? { list: snap.data.reservoirs, total: snap.data.total?.sameDay ?? null, source: snap.source, at: snap.dataTs }
    : null;
}

export async function riverGauges(): Promise<RiverGauge[]> {
  return (await snapshot<WaterData>('water'))?.data.rivers ?? [];
}

export async function droughtSummary(): Promise<WaterData['drought'] | null> {
  return (await snapshot<WaterData>('water'))?.data.drought ?? null;
}

/** Distancia en km entre dos puntos. Copia local para no arrastrar el pipeline. */
function distKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLon = ((bLon - aLon) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2
    + Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/**
 * Distancia máxima a la que un aforo o un embalse dice algo del sitio.
 *
 * Veinticinco kilómetros. Más allá, el caudal es de otra cuenca o de otro tramo
 * y presentarlo como «el riu que tens a prop» es afirmar algo que no se sostiene
 * — el mismo criterio que separa `adjacent` de `nearest` en el territorio.
 */
const MAX_KM = 25;

export interface WaterNearby {
  reservoir: (Reservoir & { distKm: number }) | null;
  river: (RiverGauge & { distKm: number }) | null;
  drought: DroughtEntry | null;
  /** El registro de sequía solo cubre las conques internes. */
  droughtCovered: boolean;
  lastChange: string | null;
  source: string;
}

/**
 * El agua cerca de una ubicación.
 *
 * Devuelve null cuando no hay nada que decir: sin aforo cerca, sin embalse cerca
 * y con el estado de sequía en normalidad, un bloque de agua sería una caja vacía
 * con un título.
 */
export async function waterNear(loc: Location): Promise<WaterNearby | null> {
  const snap = await snapshot<WaterData>('water');
  if (!snap || loc.lat == null || loc.lon == null) return null;

  const nearest = <T extends { lat: number; lon: number }>(list: T[]) => {
    let best: (T & { distKm: number }) | null = null;
    for (const x of list) {
      const d = distKm(loc.lat!, loc.lon!, x.lat, x.lon);
      if (d <= MAX_KM && (!best || d < best.distKm)) best = { ...x, distKm: Math.round(d * 10) / 10 };
    }
    return best;
  };

  const ine5 = loc.municipiIne5 ?? '';
  const drought = snap.data.drought.byMunicipality[ine5] ?? null;

  // El aforo más cercano, pero solo si tiene caudal: uno que solo publica el
  // nivel del agua en metros no le dice nada a nadie sin la escala del tramo.
  const river = nearest(snap.data.rivers.filter((r) => r.flow != null));
  const reservoir = nearest(snap.data.reservoirs);

  const abnormal = drought != null && drought.hydro !== 'NORMALITAT';
  if (!river && !reservoir && !abnormal) return null;

  return {
    reservoir,
    river,
    // El estado normal no se muestra en la ficha: 628 de 630 municipios lo tienen
    // y una línea idéntica en todas las páginas deja de leerse. Cuando cambia, se
    // ve — que es justo cuando importa.
    drought: abnormal ? drought : null,
    droughtCovered: drought != null,
    lastChange: snap.data.drought.lastChange,
    source: snap.source,
  };
}

/** Colores del semáforo oficial de sequía de la Generalitat. */
export const DROUGHT_LEVELS: Record<string, { label: string; labelEs: string; color: string; ink: string }> = {
  NORMALITAT: { label: 'Normalitat', labelEs: 'Normalidad', color: 'var(--good)', ink: 'oklch(98% 0.01 155)' },
  PREALERTA: { label: 'Prealerta', labelEs: 'Prealerta', color: 'var(--cap-yellow)', ink: 'oklch(22% 0.04 95)' },
  ALERTA: { label: 'Alerta', labelEs: 'Alerta', color: 'var(--cap-orange)', ink: 'oklch(20% 0.04 55)' },
  EXCEPCIONALITAT: { label: 'Excepcionalitat', labelEs: 'Excepcionalidad', color: 'var(--cap-red)', ink: 'oklch(98% 0.01 27)' },
  'PREEMERGÈNCIA': { label: 'Preemergència', labelEs: 'Preemergencia', color: 'oklch(45% 0.18 20)', ink: 'oklch(98% 0.01 20)' },
  'EMERGÈNCIA': { label: 'Emergència', labelEs: 'Emergencia', color: 'oklch(38% 0.16 15)', ink: 'oklch(98% 0.01 15)' },
  'EMERGÈNCIA I': { label: 'Emergència I', labelEs: 'Emergencia I', color: 'oklch(38% 0.16 15)', ink: 'oklch(98% 0.01 15)' },
  'EMERGÈNCIA II': { label: 'Emergència II', labelEs: 'Emergencia II', color: 'oklch(32% 0.15 12)', ink: 'oklch(98% 0.01 12)' },
};

/** El nivel de sequía, con el nombre en el idioma de la página. */
export function droughtLevel(state: string, lang: Lang = 'ca'): { label: string; color: string; ink: string } {
  const lv = DROUGHT_LEVELS[state];
  if (!lv) return { label: state, color: 'var(--muted)', ink: 'var(--paper)' };
  return lang === 'es' ? { ...lv, label: lv.labelEs } : lv;
}

/**
 * El nombre entero de un embalse en castellano: «Embalse de Sau (Vilanova de
 * Sau)». Solo cambia la palabra común del principio; el topónimo es el oficial.
 */
export function reservoirTitle(raw: string, lang: Lang = 'ca'): string {
  return lang === 'es' ? raw.replace(/^Embassament\b/, 'Embalse') : raw;
}

/**
 * El río de una cuenca, para escribir «cuenca del Ter».
 *
 * El registro trae el nombre con artículo y en catalán: «El Ter», «La Muga»,
 * «L'Ebre». En castellano el artículo del río no forma parte del nombre —se
 * escribe «la cuenca del Ter»— y el Ebro es el único que tiene nombre propio en
 * castellano. Lo que no lleva artículo («Riera de Riudecanyes») se queda igual.
 */
const RIVERS_ES: Record<string, string> = { "L'Ebre": 'el Ebro', 'L’Ebre': 'el Ebro' };

export function basinName(basin: string, lang: Lang = 'ca'): string {
  if (lang !== 'es') return basin;
  if (RIVERS_ES[basin]) return RIVERS_ES[basin];
  const m = /^(El|La|Els|Les) (.+)$/.exec(basin);
  if (!m) return basin;
  const art = { El: 'el', La: 'la', Els: 'los', Les: 'las' }[m[1] as 'El' | 'La' | 'Els' | 'Les'];
  return `${art} ${m[2]}`;
}

/** «de la Muga», «del Ter», «de l'Ebre»; en castellano, «del Ebro». */
export function deBasin(basin: string, lang: Lang = 'ca'): string {
  if (lang !== 'es') return deName(basin);
  const n = basinName(basin, lang);
  return n.startsWith('el ') ? `del ${n.slice(3)}` : `de ${n}`;
}

/**
 * Color del nivel de un embalse.
 *
 * Escala propia y continua, no un semáforo: no hay ningún umbral oficial que
 * diga a partir de qué porcentaje un embalse está «mal». Depende del embalse, de
 * la época del año y de para qué sirve, así que poner tres bandas de colores
 * sería inventarse una norma. Un degradado dice «más o menos lleno» sin fingir
 * que existe una línea roja.
 */
/**
 * El nom d'un aforament, sense l'etiqueta de tipus de l'ACA.
 *
 * Els noms del registre porten davant de quina mena d'estacio es tracta, i
 * **de vegades en porten dues**: sis son `Aforament - Qualitat - <lloc>`,
 * estacions que mesuren cabal i qualitat a la vegada. Traient nomes la primera
 * etiqueta, la fitxa de Malgrat de Mar ensenyava «Qualitat - Fogars de la Selva
 * (Can Simo)» sota el titol «L'aforament mes proper»: el numero era el cabal
 * bo, pero el nom deia una altra cosa.
 *
 * Nomes es treu una paraula coneguda seguida de ` - `, i per aixo
 * «Sant Vicenç dels Horts (riu - canal de la Dreta)» es queda sencer: el seu
 * guio va dins del parentesi i no obre cap etiqueta.
 */
const GAUGE_PREFIXES = /^(Aforament|Qualitat|Embassament|Piezòmetre|Piezometre) - /;

export function gaugeName(raw: string): string {
  let out = raw.trim();
  for (let i = 0; i < 3; i++) {
    const next = out.replace(GAUGE_PREFIXES, '');
    if (next === out) break;
    out = next;
  }
  return out;
}

/**
 * El nom curt d'un embassament: ni l'etiqueta ni el municipi.
 *
 * Al registre són «Embassament de Sau (Vilanova de Sau)», i el que la gent
 * escriu és «Sau». Amb el nom sencer, al cercador «sau» hi encaixava com una
 * paraula qualsevol de dins —igual que «vilanova»—; contra el nom curt és
 * exacte, que és el que la consulta volia dir.
 *
 * L'article es conserva: és «la Baells» i «la Llosa del Cavall», i qui hagi de
 * compondre la frase té `deName()`.
 */
export function reservoirName(raw: string, lang: Lang = 'ca'): string {
  const short = raw
    .trim()
    .replace(/^(?:.* - .*?)?Embassament\s+(de\s+l'|de\s+|d')/i, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
  // En castellano, con el artículo del nombre en mayúscula: «La Baells».
  return placeName(short, lang);
}

export function reservoirColor(pct: number): string {
  const k = Math.max(0, Math.min(1, pct / 100));
  const l = 55 + k * 12;
  const c = 0.05 + k * 0.09;
  const hue = 40 + k * 200;   // ocre seco → azul lleno
  return `oklch(${l.toFixed(0)}% ${c.toFixed(3)} ${hue.toFixed(0)})`;
}
