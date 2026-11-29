/**
 * Els ecos que no són pluja: parcs eòlics, antenes, carenes.
 *
 * La composició europea ja ve filtrada, però hi queden parcs eòlics que surten
 * hores i hores com un nucli de 60 dBZ clavat a lloc —a la Montagne Noire, el
 * 27 de novembre de 2026, tot el matí—. Damunt d'un mapa són una tempesta que
 * no existeix, i avançats dues hores, una tempesta que viatja.
 *
 * El que els delata no és la intensitat: és que **són petits, sols i sempre al
 * mateix lloc**. Es compta, per píxel, quina part del temps hi ha un eco petit
 * i aïllat. Un ruixat de debò es mou o dura poc; un molí no. I dins d'una taca
 * gran no es toca res: allà, si hi ha molins, també hi plou. Ni tampoc en una
 * taca petita **amb pluja al voltant**: les vores d'una pluja feble són plenes
 * de trossets, i la primera versió, que no ho mirava, se'ls menjava.
 *
 * I un cas no cal comptar-lo: un punt de quatre quilòmetres amb més de 35 dBZ i
 * ni una gota al voltant. Una tempesta no fa això; un molí o un avió, sí.
 *
 * No importa res.
 */

/** Una taca més gran que això —uns 80 km²— no es mira: és pluja. */
export const SMALL_PX = 80;
/** Memòria: unes disset hores d'imatges cada cinc minuts. */
const MEMORY = 200;
/** Part del temps a partir de la qual un eco petit és fix. */
const FIXED = 0.15;
/** Amb poca memòria cal més insistència, perquè un ruixat quiet no s'hi confongui. */
const FIXED_YOUNG = 0.45;
const YOUNG = 100;
/** Fins on es mira si hi ha pluja al voltant, i quina part n'hi pot haver. */
const AROUND_PX = 12;
const AROUND_SHARE = 0.03;
/** Un punt així de petit i així de fort, tot sol, no és pluja. */
const SPIKE_PX = 4;
const SPIKE_DBZ = 35;

/** Dues hores d'imatges abans de treure res. */
export const MIN_SEEN = 24;

export interface ClutterMap { n: number; freq: Float32Array }

/** Les taques de com a molt `SMALL_PX` píxels i soles, cadascuna amb els seus píxels. */
export function smallBlobs(d: Float32Array, w: number, h: number, min = 10): number[][] {
  const seen = new Uint8Array(d.length);
  const out: number[][] = [];
  const stack: number[] = [];
  for (let s = 0; s < d.length; s++) {
    if (seen[s] || d[s] < min) continue;
    const blob: number[] = [];
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      blob.push(i);
      const x = i % w;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * w + dx;
          if (x + dx < 0 || x + dx >= w || j < 0 || j >= w * h || seen[j] || d[j] < min) continue;
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (blob.length <= SMALL_PX && alone(d, w, h, blob)) out.push(blob);
  }
  return out;
}

/** Si al voltant d'una taca no hi ha gairebé cap eco més. */
function alone(d: Float32Array, w: number, h: number, blob: number[]): boolean {
  let x0 = w; let x1 = 0; let y0 = h; let y1 = 0;
  for (const i of blob) {
    const x = i % w;
    const y = (i - x) / w;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  x0 = Math.max(0, x0 - AROUND_PX); x1 = Math.min(w - 1, x1 + AROUND_PX);
  y0 = Math.max(0, y0 - AROUND_PX); y1 = Math.min(h - 1, y1 + AROUND_PX);
  let n = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (d[y * w + x] >= 10) n++;
  return n - blob.length <= AROUND_SHARE * (x1 - x0 + 1) * (y1 - y0 + 1);
}

/** Apunta una imatge (crua, sense netejar) al mapa d'ecos fixos. */
export function learnClutter(map: ClutterMap, blobs: number[][]): void {
  map.n++;
  const a = 1 / Math.min(map.n, MEMORY);
  for (let i = 0; i < map.freq.length; i++) map.freq[i] *= 1 - a;
  for (const b of blobs) for (const i of b) map.freq[i] += a;
}

/** Treu d'una imatge les taques petites que cauen damunt d'un eco fix. Torna quantes. */
export function removeClutter(d: Float32Array, w: number, h: number, map: ClutterMap, blobs: number[][]): number {
  // Amb poques imatges no se sap què és fix: tot hi sortiria sempre al mateix lloc.
  const limit = map.n < MIN_SEEN ? Infinity : map.n < YOUNG ? FIXED_YOUNG : FIXED;
  const around = (i: number, r: number, visit: (j: number) => void) => {
    const x = i % w;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const j = i + dy * w + dx;
        if (x + dx >= 0 && x + dx < w && j >= 0 && j < w * h) visit(j);
      }
    }
  };
  let removed = 0;
  for (const b of blobs) {
    let on = 0;
    let top = 0;
    for (const i of b) {
      top = Math.max(top, d[i]);
      let fixed = false;
      around(i, 1, (j) => { if (map.freq[j] >= limit) fixed = true; });
      if (fixed) on++;
    }
    const spike = b.length <= SPIKE_PX && top >= SPIKE_DBZ;
    if (!spike && on < b.length * 0.4) continue;
    for (const i of b) {
      d[i] = 0;
      // I la vora feble que l'envolta, que si no quedaria com un anell.
      around(i, 2, (j) => { if (d[j] < 10) d[j] = 0; });
    }
    removed++;
  }
  return removed;
}
