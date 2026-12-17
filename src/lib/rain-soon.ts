/**
 * Plou, plourà d'aquí a poc o plou a prop: el que el radar diu d'un punt.
 *
 * ## Com es decideix
 *
 * Per a cada pas de cinc minuts es miren els píxels del voltant del punt a la
 * imatge (observada o prevista) i es compta quina **part** té pluja. El cercle
 * creix amb l'antelació, perquè l'error de posició també: ara és de 2 km i
 * d'aquí a dues hores, de 12. Aquella part és el que es compara amb els
 * llindars, i els llindars surten de mesurar quantes vegades ha plogut de
 * debò: vegeu `AGENTS.md`, «Plou d'aquí a uns minuts».
 *
 * ## Dues paraules i no un percentatge
 *
 * «Plourà» només es diu de la primera mitja hora, i vol dir que, quan s'ha dit,
 * ha plogut quatre cops de cada cinc o més; «és possible», que la meitat o més,
 * i només fins a una hora. Un percentatge exacte seria fer veure que se sap més
 * del que se sap.
 *
 * Mesurat amb la pluja de Catalunya del 29 de novembre al 17 de desembre de
 * 2026: «plourà» fins a 30 minuts, 88 %; de 30 a 60, només 68 %. «És possible»
 * a una hora, 60 %; d'una a dues, 45 %. Per això els dos topalls.
 *
 * No dir res no vol dir «no plourà»: la previsió només mou la pluja que ja hi
 * és, i no veu la que encara ha de néixer.
 *
 * ## Restricció
 *
 * No importa res: ho carreguen els dos workers del radar, la pàgina i les proves.
 */

/** Per sobre d'això plou: el primer color opac del mapa. */
export const WET = 15;
/** Minuts per pas. */
export const STEP_MIN = 5;

interface Grid { w: number; h: number; d: ArrayLike<number> }

/** El radi on es mira, en píxels d'un quilòmetre, segons el pas. */
export function radiusAt(step: number): number {
  return 2 + step * 0.4;
}

/** La part del cercle on plou, i la intensitat del que hi plou (la mitjana dels píxels molls). */
export function shareAt(f: Grid, cx: number, cy: number, r: number): { share: number; dbz: number } {
  let n = 0;
  let wet = 0;
  let sum = 0;
  for (let y = Math.ceil(cy - r); y <= cy + r; y++) {
    for (let x = Math.ceil(cx - r); x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= f.w || y >= f.h || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
      n++;
      const v = f.d[y * f.w + x];
      if (v >= WET) { wet++; sum += v; }
    }
  }
  return { share: n ? wet / n : 0, dbz: wet ? sum / wet : 0 };
}

/**
 * La sèrie d'un punt, dos caràcters per pas: la part del cercle amb pluja, en
 * desenes (`0`–`9`, i `a` és tot), i la intensitat (`0` res, `1` feble, `2`
 * moderada, `3` forta, `4` molt forta). És el que es publica: un text de
 * cinquanta lletres per punt, i cap punt sec.
 */
export function seriesOf(frames: Grid[], x: number, y: number): string | null {
  let s = '';
  let any = false;
  frames.forEach((f, k) => {
    const { share, dbz } = shareAt(f, x, y, radiusAt(k));
    const p = Math.floor(share * 10 + 1e-9);
    if (p >= 2) any = true;
    s += p.toString(11) + String(levelOf(dbz));
  });
  return any ? s : null;
}

/** De dBZ a les quatre paraules de la llegenda del mapa. */
export function levelOf(dbz: number): 0 | 1 | 2 | 3 | 4 {
  if (dbz < WET) return 0;
  if (dbz < 27) return 1;
  if (dbz < 37) return 2;
  return dbz < 47 ? 3 : 4;
}

/** El fitxer que deixa el worker per a les fitxes. Els punts sense res a prop no hi són. */
export const OPERA_POINTS = 'opera/punts';
export interface OperaPoints {
  time: number;
  /** `[sèrie o null, km fins a la pluja més propera o null, rumb]`. */
  points: Record<string, [string | null, number | null, number | null]>;
}

export interface SoonVerdict {
  /** Ara, segur que sí, o potser. */
  kind: 'now' | 'sure' | 'maybe';
  /** Passos des de l'última imatge fins que comença. Zero si ja plou. */
  start: number;
  /** Fins quan, si es veu acabar i aquella part també és de fiar. Null si no. */
  end: number | null;
  level: 1 | 2 | 3 | 4;
}

/** Els llindars, en desenes del cercle. Mesurats: vegeu la capçalera. */
export const SURE = 6;
export const MAYBE = 3;
/** Fins on es diu «plourà»: de 30 a 60 minuts s'encertava dues vegades de cada tres. */
export const SURE_MAX = 6;
/** Fins on es diu «és possible»: més enllà de l'hora plovia menys de la meitat de les vegades. */
export const MAYBE_MAX = 12;
/** Passos seguits que fan falta: un de sol és una vora que passa fregant. */
const RUN = 2;
/** Fins on es diu quan s'acaba: més lluny, un final és pura endevinalla. */
const END_MAX = 12;

export function verdictOf(series: string): SoonVerdict | null {
  const p = Array.from({ length: series.length / 2 }, (_, k) => parseInt(series[k * 2], 11));
  const level = (k: number) => Number(series[k * 2 + 1]);
  const runFrom = (min: number, from: number) => {
    for (let k = from; k + RUN <= p.length; k++) {
      if (p.slice(k, k + RUN).every((x) => x >= min)) return k;
    }
    return -1;
  };

  const now = p[0] >= 4;
  const sure = runFrom(SURE, 1);
  const maybe = runFrom(MAYBE, 1);
  if (!now && maybe < 0) return null;
  /*
   * Quan comença: el primer pas de la ratxa que arriba al llindar de «potser»,
   * encara que sigui un «segur»: la pluja comença per la vora i no pel mig.
   */
  const start = now ? 0 : maybe;
  if (start > MAYBE_MAX) return null;
  const kind = now ? 'now' as const : sure > 0 && start <= SURE_MAX ? 'sure' as const : 'maybe' as const;

  let end: number | null = null;
  for (let k = Math.max(start, 1); k < p.length; k++) {
    if (p[k] >= MAYBE) continue;
    // Només si després ja no torna: «fins a les set» i que segueixi plovent no és un final.
    if (k <= END_MAX && p.slice(k).every((x) => x < MAYBE)) end = k;
    break;
  }
  let top = 1;
  for (let k = start; k < (end ?? Math.min(p.length, start + 6)); k++) {
    if (p[k] >= MAYBE) top = Math.max(top, level(k));
  }
  return { kind, start, end, level: top as 1 | 2 | 3 | 4 };
}

/** Fins on es busca pluja a prop, en quilòmetres. */
export const AROUND_KM = 30;
/** Píxels molls en un quadrat de cinc per cinc perquè un eco compti: un punt sol no és pluja. */
const SOLID = 8;

/** Els píxels on plou de debò, per a `nearestRain`. */
export function solidRain(f: Grid): Uint8Array {
  const out = new Uint8Array(f.w * f.h);
  for (let y = 2; y < f.h - 2; y++) {
    for (let x = 2; x < f.w - 2; x++) {
      if (f.d[y * f.w + x] < WET) continue;
      let n = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (f.d[(y + dy) * f.w + x + dx] >= WET) n++;
      if (n >= SOLID) out[y * f.w + x] = 1;
    }
  }
  return out;
}

/** La pluja més propera a un punt: quilòmetres i rumb cap on és (0 nord, 90 est). */
export function nearestRain(
  solid: Uint8Array, w: number, h: number, cx: number, cy: number, kmPx: number,
): { km: number; deg: number } | null {
  const r = Math.ceil(AROUND_KM / kmPx);
  let best = Infinity;
  let bx = 0;
  let by = 0;
  const x0 = Math.max(0, Math.round(cx) - r);
  const x1 = Math.min(w - 1, Math.round(cx) + r);
  const y0 = Math.max(0, Math.round(cy) - r);
  const y1 = Math.min(h - 1, Math.round(cy) + r);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!solid[y * w + x]) continue;
      const d = (x - cx) ** 2 + (y - cy) ** 2;
      if (d < best) { best = d; bx = x - cx; by = y - cy; }
    }
  }
  const km = Math.sqrt(best) * kmPx;
  if (km > AROUND_KM) return null;
  return { km: Math.round(km), deg: Math.round((Math.atan2(bx, -by) * 180) / Math.PI + 360) % 360 };
}
