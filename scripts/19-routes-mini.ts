/**
 * Els itineraris en petit: el perfil de la targeta i el traçat del mapa de zona.
 *
 *   npm run data:routes-mini     (també al final de `data:routes`)
 *
 * La geometria sencera són 8,6 MB en 901 fitxers, un per itinerari, perquè cada
 * fitxa n'ensenya un. Una llista en vol cent alhora i no pot obrir-los tots: se
 * n'escriu aquí una versió reduïda, ja projectada, en un sol fitxer que només
 * llegeix el servidor.
 *
 * Sortida: data/build/routes-mini.json, que es versiona.
 *
 *  · `p`: el perfil en 33 altures de 0 a 40, sobre un eix de 300 m com a mínim,
 *    perquè un passeig pla es vegi pla.
 *  · `z`: el traçat simplificat a 160 m, en quarts d'unitat del mapa de comarques.
 *  · `m`: el mateix, molt més gruixut, per al mapa de tot el país.
 *  · `zones`: el requadre de cada comarca, en unitats del mapa.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { projectToMap, type MapProjection } from '../src/lib/mercator.ts';
import { build } from './lib/paths.ts';

type P = [number, number];
interface Geo { trace: P[][]; profile: P[] | null }

/** Els vèrtexs que fan falta per no separar-se més de `tol` de la línia. */
function simplify(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [x0, y0] = pts[a];
    const dx = pts[b][0] - x0;
    const dy = pts[b][1] - y0;
    const len = Math.hypot(dx, dy);
    let far = -1;
    let max = tol;
    for (let i = a + 1; i < b; i++) {
      // En un circuit els dos extrems coincideixen: la distància és al punt.
      const d = len < 1e-9
        ? Math.hypot(pts[i][0] - x0, pts[i][1] - y0)
        : Math.abs(dy * (pts[i][0] - x0) - dx * (pts[i][1] - y0)) / len;
      if (d > max) { max = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/**
 * Cus les vies que es toquen abans de simplificar: simplificant via a via, un
 * itinerari de mil trossos de cent metres no s'aprimaria gens.
 */
function chains(lines: P[][], close: number): P[][] {
  const left = lines.map((l) => l.slice());
  const out: P[][] = [];
  const near = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]) < close;
  while (left.length) {
    let c = left.shift()!;
    for (let grew = true; grew;) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const w = left[i];
        const [a, b] = [w[0], w[w.length - 1]];
        if (near(c[c.length - 1], a)) c = c.concat(w);
        else if (near(c[c.length - 1], b)) c = c.concat(w.slice().reverse());
        else if (near(c[0], b)) c = w.concat(c);
        else if (near(c[0], a)) c = w.slice().reverse().concat(c);
        else continue;
        left.splice(i, 1);
        grew = true;
        break;
      }
    }
    out.push(c);
  }
  return out;
}

function path(lines: P[][], tol: number, k: number): string {
  let d = '';
  for (const l of lines) {
    let px = 0;
    let py = 0;
    let first = true;
    for (const [x, y] of simplify(l, tol)) {
      const X = Math.round(x * k);
      const Y = Math.round(y * k);
      if (first) d += `M${X} ${Y}l`;
      else if (X !== px || Y !== py) d += `${d.endsWith('l') ? '' : ' '}${X - px} ${Y - py}`;
      first = false;
      px = X;
      py = Y;
    }
    if (d.endsWith('l')) d = `${d}0 0`;
  }
  return d;
}

const { projection } = JSON.parse(readFileSync(build('geo', 'comarques-map.json'), 'utf8')) as { projection: MapProjection };
const { routes } = JSON.parse(readFileSync(build('routes.json'), 'utf8')) as { routes: Array<{ slug: string; comarques: string[] }> };

const mini: Record<string, { p: number[] | null; z: string; m: string }> = {};
for (const r of routes) {
  const g = JSON.parse(readFileSync(build('routes', `${r.slug}.json`), 'utf8')) as Geo;
  const lines = chains(
    g.trace.map((l) => l.map(([lat, lon]) => projectToMap(lon, lat, projection) as P)).filter((l) => l.length > 1), 0.05,
  );
  let p: number[] | null = null;
  if (g.profile && g.profile.length > 2) {
    const prof = g.profile;
    const total = prof[prof.length - 1][0];
    const alts = Array.from({ length: 33 }, (_, i) => {
      const m = (i / 32) * total;
      const k = Math.max(1, prof.findIndex((q) => q[0] >= m));
      const [a, b] = [prof[k - 1], prof[k]];
      return a[1] + ((b[1] - a[1]) * (m - a[0])) / Math.max(1, b[0] - a[0]);
    });
    const lo = Math.min(...alts);
    const span = Math.max(300, Math.max(...alts) - lo);
    p = alts.map((v) => Math.round(((v - lo) / span) * 40));
  }
  mini[r.slug] = { p, z: path(lines, 0.6, 4), m: path(lines, 2.5, 1) };
}

interface Feature { properties: { code: string }; geometry: { type: string; coordinates: P[][] | P[][][] } }
const zones: Record<string, [number, number, number, number]> = {};
for (const f of (JSON.parse(readFileSync(build('geo', 'comarques.geojson'), 'utf8')) as { features: Feature[] }).features) {
  const pts = (f.geometry.coordinates as P[][][]).flat(f.geometry.type === 'MultiPolygon' ? 2 : 1) as unknown as P[];
  const xy = pts.map(([lon, lat]) => projectToMap(lon, lat, projection));
  const xs = xy.map((q) => q[0]);
  const ys = xy.map((q) => q[1]);
  zones[f.properties.code] = [
    Math.floor(xs.reduce((a, b) => Math.min(a, b))), Math.floor(ys.reduce((a, b) => Math.min(a, b))),
    Math.ceil(xs.reduce((a, b) => Math.max(a, b))), Math.ceil(ys.reduce((a, b) => Math.max(a, b))),
  ];
}

const out = JSON.stringify({ routes: mini, zones });
writeFileSync(build('routes-mini.json'), out, 'utf8');
const sum = (k: 'z' | 'm') => Object.values(mini).reduce((s, r) => s + r[k].length, 0);
console.log(`${routes.length} itineraris en petit · ${(out.length / 1024).toFixed(0)} kB`
  + ` (zona ${(sum('z') / 1024).toFixed(0)}, país ${(sum('m') / 1024).toFixed(0)})`);
