import type { Dem } from './dem.ts';

/**
 * La silueta: com es veu el cim des del costat on més destaca.
 *
 * Es projecten les alçades del model d'elevació sobre una pantalla de vuit
 * quilòmetres d'ample. La carena del davant agafa 1,2 km per davant del cim i
 * 400 m per darrere; la del fons, els sis quilòmetres següents. Es proven vuit
 * direccions i es queda la que deixa el cim més alt per sobre dels costats.
 */
const SKY_N = 81;
const SKY_HALF_M = 4_000;
const DIRS = ['S', 'SO', 'O', 'NO', 'N', 'NE', 'E', 'SE'] as const;

export async function skyline(dem: Dem, p: { lat: number; lon: number; ele: number }) {
  const cos = Math.cos((p.lat * Math.PI) / 180);
  let best: { from: string; near: number[]; far: number[]; score: number } | null = null;
  for (const [k, from] of DIRS.entries()) {
    // Des del sud es mira cap al nord: l'angle de la vista, en graus des del nord.
    const a = (k * Math.PI) / 4;
    const [dx, dy] = [Math.sin(a), Math.cos(a)];
    const [rx, ry] = [dy, -dx];
    const near: number[] = [];
    const far: number[] = [];
    for (let i = 0; i < SKY_N; i++) {
      const u = ((i / (SKY_N - 1)) * 2 - 1) * SKY_HALF_M;
      const at = async (v: number) => (await dem.elevationAt(
        p.lat + (ry * u + dy * v) / 111_200, p.lon + (rx * u + dx * v) / (111_200 * cos),
      )) ?? 0;
      let n = 0;
      for (let v = -1_200; v <= 400; v += 80) n = Math.max(n, await at(v));
      let f = 0;
      for (let v = 480; v <= 6_000; v += 160) f = Math.max(f, await at(v));
      near.push(n);
      far.push(f);
    }
    // El píxel del model escapça el cim: se li torna l'altitud.
    const mid = (SKY_N - 1) / 2;
    const lift = Math.max(0, p.ele - near[mid]);
    for (let i = mid - 4; i <= mid + 4; i++) near[i] = Math.max(near[i], Math.min(p.ele, near[i] + lift * Math.exp(-(((i - mid) / 1.6) ** 2))));
    const sides = near.filter((_, i) => Math.abs(i - mid) > 5);
    // Compta quant baixen els costats i que cap punt de la mateixa carena no el tapi.
    const score = p.ele - sides.reduce((x, y) => x + y, 0) / sides.length
      - 2 * Math.max(0, Math.max(...near) - p.ele) - 0.3 * Math.max(0, Math.max(...far) - p.ele);
    if (!best || score > best.score) best = { from, near: near.map(Math.round), far: far.map(Math.round), score };
  }
  return { from: best!.from, near: best!.near, far: best!.far };
}
