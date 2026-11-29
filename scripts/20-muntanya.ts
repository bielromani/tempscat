/**
 * Els dibuixos de `/neu` i de `/senderisme`, del model d'elevació.
 *
 *   npm run data:muntanya
 *
 *  · `resorts`: la silueta de cada estació d'esquí, vista cap al punt més alt que
 *    té a la vora. Les coordenades d'FGC són les de la base.
 *  · `skyline`: el perfil del país d'oest a est, vist des del sud. A cada columna,
 *    la cota més alta: al fons, el Pirineu; al davant, les serres de sota.
 *
 * Sortida: data/build/muntanya-siluetes.json, que es versiona.
 */
import { writeFileSync } from 'node:fs';
import { createDem } from './lib/dem.ts';
import { build } from './lib/paths.ts';
import { skyline } from './lib/skyline.ts';

const RESORTS: Array<[string, number, number]> = [
  ['boi-taull', 42.4771, 0.869774], ['espot', 42.564126, 1.093954], ['la-molina', 42.336696, 1.942802],
  ['port-aine', 42.428325, 1.211841], ['vall-de-nuria', 42.397721, 2.15871], ['vallter', 42.427676, 2.265226],
];

const dem = createDem();
const resorts: Record<string, unknown> = {};
for (const [slug, lat0, lon0] of RESORTS) {
  // La base de la Molina és lluny de la Tosa, i la resta no.
  const R = slug === 'la-molina' ? 4_800 : 3_000;
  let top = { lat: lat0, lon: lon0, ele: 0 };
  const cos = Math.cos((lat0 * Math.PI) / 180);
  for (let y = -R; y <= R; y += 150) {
    for (let x = -R; x <= R; x += 150) {
      if (Math.hypot(x, y) > R) continue;
      const [lat, lon] = [lat0 + y / 111_200, lon0 + x / (111_200 * cos)];
      const ele = (await dem.elevationAt(lat, lon)) ?? 0;
      if (ele > top.ele) top = { lat, lon, ele };
    }
  }
  resorts[slug] = { alt: Math.round(top.ele), ...(await skyline(dem, top)) };
  console.log(slug, Math.round(top.ele));
}

const LON = [0.6, 3.25] as const;
const N = 221;
async function ridge(from: number, to: number): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < N; i++) {
    let m = 0;
    for (let lat = from; lat <= to; lat += 0.004) m = Math.max(m, (await dem.elevationAt(lat, LON[0] + ((LON[1] - LON[0]) * i) / (N - 1))) ?? 0);
    out.push(Math.round(m));
  }
  return out;
}
const out = { resorts, skyline: { lon: LON, far: await ridge(42.15, 42.88), near: await ridge(41.65, 42.15) } };
writeFileSync(build('muntanya-siluetes.json'), JSON.stringify(out), 'utf8');
console.log('fet', Math.max(...out.skyline.far), Math.max(...out.skyline.near));
