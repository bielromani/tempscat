/**
 * La graella del radar i com viatja fins al navegador.
 *
 * ## Dues finestres
 *
 * La de **càlcul** és molt més gran que el mapa: la pluja que arribarà d'aquí a
 * dues hores ara és lluny, i amb un front a 60 km/h això són 120 km més enllà
 * del que es veu. La **visible** és on deixa arribar el mapa
 * (`MAP_MAX_BOUNDS`), i és l'únic que baixa el navegador.
 *
 * Totes dues són en Web Mercator i amb el mateix píxel —0,0125° de longitud,
 * un quilòmetre—, així que la visible és un retall exacte de l'altra.
 *
 * ## Un byte per píxel, i és la dada
 *
 * El que viatja no és una imatge pintada: és la reflectivitat, i el color el
 * posa la targeta gràfica. Interpolant colors, entre el blau de la pluja feble
 * i el groc de la forta hi sortiria un verd que no és cap intensitat. I el
 * passat i el futur surten de la mateixa imatge i pel mateix camí: l'ull no té
 * res per distingir-los que no sigui el que diu el rètol.
 *
 * No importa res: ho carreguen el worker, la pàgina i les proves.
 */

export interface MercGrid {
  /** Cantó de dalt a l'esquerra, en píxels des del −180° i del pol nord de Mercator. */
  x0: number;
  y0: number;
  w: number;
  h: number;
}

/** Píxels que fa el món sencer d'ample: 360 / 0,0125. */
export const WORLD_PX = 28_800;

export function pxOf(lon: number): number {
  return ((lon + 180) / 360) * WORLD_PX;
}

export function pyOf(lat: number): number {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD_PX;
}

export function lonOf(px: number): number {
  return (px / WORLD_PX) * 360 - 180;
}

export function latOf(py: number): number {
  return (180 / Math.PI) * Math.atan(Math.sinh(Math.PI * (1 - (2 * py) / WORLD_PX)));
}

/** Una finestra en graus, arrodonida cap enfora a múltiples de `k` píxels. */
function gridOf(b: { west: number; east: number; south: number; north: number }, k: number): MercGrid {
  const x0 = Math.floor(pxOf(b.west));
  const y0 = Math.floor(pyOf(b.north));
  return {
    x0,
    y0,
    w: Math.ceil((pxOf(b.east) - x0) / k) * k,
    h: Math.ceil((pyOf(b.south) - y0) / k) * k,
  };
}

/** La finestra de càlcul: uns 170 km més enllà del mapa per tots quatre costats. */
export const CALC = gridOf({ west: -2.7, east: 6.2, south: 38.3, north: 45 }, 8);
/** La que es veu: `MAP_MAX_BOUNDS` de `webmap.ts`. */
export const VIEW = gridOf({ west: -0.6, east: 4.1, south: 39.9, north: 43.5 }, 8);

/** Cinc minuts entre imatges, que és el pas de la composició europea. */
export const STEP_S = 300;
/** Passos de passat i de futur: dues hores de cada. */
export const PAST_STEPS = 24;
export const FUTURE_STEPS = 24;
/** Imatges que entren a cada mesura del moviment. */
export const MOTION_FRAMES = 7;
/** El moviment es torna a mesurar cada mitja hora de passat: un front gira. */
export const MOTION_EVERY = 6;
export const MOTIONS = PAST_STEPS / MOTION_EVERY + 1;

/** Per sota d'això no es desa res: és soroll, i cada píxel amb soroll pesa. */
export const MIN_DBZ = 5;
/** Graons per dBZ. El byte 0 és «res»; el 255, 85 dBZ. */
export const DBZ_SCALE = 3;

export function encodeDbz(dbz: number): number {
  return dbz < MIN_DBZ ? 0 : Math.min(255, Math.round(dbz * DBZ_SCALE));
}

/** L'atles: totes les imatges en una sola, per files. Una petició en comptes de quaranta-nou. */
export const ATLAS_COLS = 7;
export const ATLAS_FRAMES = PAST_STEPS + 1 + FUTURE_STEPS;
export const ATLAS_ROWS = Math.ceil(ATLAS_FRAMES / ATLAS_COLS);

/** Un píxel de moviment per cada vuit de radar, amb u al vermell i v al verd. */
export const MOTION_PX = 8;
/** El byte 128 és quiet; cada graó, un vuitè de píxel per pas (uns 1,6 km/h). */
export const MOTION_SCALE = 8;

export function encodeMotion(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v * MOTION_SCALE) + 128));
}

/**
 * La previsió de dues hores, en públic o només amb `?futur=1`, al radar i a les
 * fitxes. Pública des del 17 de desembre de 2026, després de veure-la encertar
 * amb pluja d'aquí: els resultats són a `opera/encert.json` del magatzem
 * (`radar-nowcast.ts`). Amb OPERA de més de `OPERA_MAX_AGE_MIN`, tot torna sol
 * al radar de RainViewer.
 */
export const NOWCAST_PUBLIC = true;

export const OPERA_DIR = 'opera';
export const OPERA_INDEX = `${OPERA_DIR}/index`;
export const OPERA_SCORES = `${OPERA_DIR}/encert`;

/** Amb una última imatge més vella que això, el mapa torna al radar de reserva. */
export const OPERA_MAX_AGE_MIN = 30;

export interface OperaIndex {
  /** L'instant de l'última imatge observada, en segons. És també el nom dels fitxers. */
  time: number;
  /** Instants de passat que la font no va publicar: es repeteix la imatge d'abans i no compten. */
  missing: number[];
}

/** Encerts, falses alarmes i no vistos, per `llindar/minuts`. */
export type Tally = Record<string, [number, number, number]>;

export interface OperaScores {
  since: string;
  /** L'última base puntuada, perquè cap no compti dues vegades. */
  lastBase: number;
  /** Per dia UTC. Només bases amb pluja al país. */
  days: Record<string, {
    bases: number; nowcast: Tally; still: Tally;
    /** Cada frase de la fitxa: cops que s'hauria dit, cops que ha plogut, i cops que a l'hora (±15 min). */
    phrases?: Tally;
    /** Punts que s'han mullat sense ploure-hi d'entrada, i quants s'havien anunciat. */
    caught?: [number, number];
  }>;
}
