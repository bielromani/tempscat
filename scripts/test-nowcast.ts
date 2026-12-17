/**
 * Que la previsió del radar vagi cap on va la pluja, i que la graella caigui a lloc.
 *
 *   npm run test:nowcast
 *
 * Amb pluges sintètiques de moviment conegut: un signe girat, un factor dos o
 * un eix intercanviat donen una previsió que es veu igual de bé i va a l'inrevés.
 */
import { learnClutter, MIN_SEEN, removeClutter, smallBlobs } from '../src/lib/clutter.ts';
import { contingency, extrapolate, motion, sampleAt, type Field } from '../src/lib/nowcast.ts';
import {
  ATLAS_FRAMES, CALC, FUTURE_STEPS, PAST_STEPS, VIEW, encodeDbz, encodeMotion, latOf, lonOf, MOTION_PX, MOTION_SCALE, pxOf, pyOf,
} from '../src/lib/radar-grid.ts';
import { nearestRain, seriesOf, solidRain, verdictOf } from '../src/lib/rain-soon.ts';
import { RAIN_DBZ, rainColor } from '../src/lib/radar-now.ts';
import { keyOf, laea } from './lib/opera.ts';

let bad = 0;
const check = (cond: boolean, msg: string) => {
  if (cond) console.log(`  ✓ ${msg}`);
  else { console.error(`  ✗ ${msg}`); bad++; }
};

const N = 240;
/** Unes quantes taques rodones, mogudes `x`,`y` píxels. */
function rain(x: number, y: number): Field {
  const d = new Float32Array(N * N);
  const blobs = [[70, 80, 14, 45], [110, 150, 22, 35], [160, 90, 10, 50], [60, 170, 18, 30]];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      for (const [cx, cy, r, top] of blobs) {
        const v = top * Math.exp(-((i - cx - x) ** 2 + (j - cy - y) ** 2) / (2 * r * r));
        if (v > d[j * N + i]) d[j * N + i] = v;
      }
    }
  }
  return { w: N, h: N, d: d.map((v) => (v < 5 ? 0 : v)) };
}

console.log('El moviment');
for (const [u, v, what] of [[4, 0, "cap a l'est"], [-3, 0, "cap a l'oest"], [0, 3, 'cap al sud'], [0, -5, 'cap al nord'], [6, -4, 'en diagonal i de pressa']] as const) {
  const frames = Array.from({ length: 5 }, (_, k) => rain(u * k - 2 * u, v * k - 2 * v));
  const f = motion(frames);
  const at = (d: Float32Array) => sampleAt({ w: f.w, h: f.h, d }, f.w * 0.46, f.h * 0.5);
  check(Math.abs(at(f.u) - u) < 0.5 && Math.abs(at(f.v) - v) < 0.5,
    `${what}: mesura (${at(f.u).toFixed(2)}, ${at(f.v).toFixed(2)}) i és (${u}, ${v})`);
  const next = extrapolate(frames[4], f, 6)[5];
  const truth = rain(u * 8, v * 8);
  const csi = (c: [number, number, number]) => c[0] / (c[0] + c[1] + c[2]);
  const good = csi(contingency(next, truth, 20, 0, 45));
  const quiet = csi(contingency(frames[4], truth, 20, 0, 45));
  check(good > 0.85 && good > quiet, `  i sis passos després encerta ${good.toFixed(2)}, contra ${quiet.toFixed(2)} de no moure res`);
}
const dry: Field = { w: N, h: N, d: new Float32Array(N * N) };
const still = motion([dry, dry, dry]);
check(still.u.every((x) => Number.isFinite(x) && Math.abs(x) < 0.01), 'sense pluja, el moviment és zero i no un NaN');
check(extrapolate(dry, still, 24).every((f) => f.d.every((x) => x === 0)), 'i no en neix cap');

console.log('\nEl recompte d\'encerts');
const dot = (x: number, y: number): Field => { const f = { w: 30, h: 30, d: new Float32Array(900) }; f.d[y * 30 + x] = 30; return f; };
check(contingency(dot(10, 10), dot(10, 10), 15, 0).join() === '1,0,0', 'el mateix punt és un encert');
check(contingency(dot(10, 10), dot(14, 10), 15, 0).join() === '0,1,1', 'a quatre píxels, sense tolerància, són dos errors');
check(contingency(dot(10, 10), dot(14, 14), 15, 4).join() === '1,0,0', 'amb quatre de tolerància, un encert');
check(contingency(dot(10, 10), dot(15, 10), 15, 4).join() === '0,1,1', 'a cinc, no');
check(contingency(dot(0, 0), dot(29, 29), 15, 4).join() === '0,1,1', 'i no dona la volta per la vora');

console.log('\nLa graella');
// Comprovat amb PROJ, la llibreria de referència.
for (const [lon, lat, c, r] of [[2.17, 41.39, 1292.0191, 3574.723], [0, 40, 1091.8353, 3704.6564], [-2.7, 45, 950.7018, 3122.8868], [6.2, 38.3, 1614.3065, 3941.5281]]) {
  const [x, y] = laea(lon, lat);
  check(Math.hypot(x - c, y - r) < 0.001, `la projecció de ${lat} N ${lon} E és la de PROJ`);
}
check(Math.abs(lonOf(pxOf(2.17)) - 2.17) < 1e-9 && Math.abs(latOf(pyOf(41.39)) - 41.39) < 1e-9, 'anar i tornar de Mercator');
check(VIEW.x0 >= CALC.x0 + 120 && VIEW.x0 + VIEW.w <= CALC.x0 + CALC.w - 120
  && VIEW.y0 >= CALC.y0 + 120 && VIEW.y0 + VIEW.h <= CALC.y0 + CALC.h - 120, 'la finestra visible té 120 km de marge per tots costats');
check(VIEW.w % MOTION_PX === 0 && VIEW.h % MOTION_PX === 0, 'el moviment hi cap just');
check(ATLAS_FRAMES === PAST_STEPS + 1 + FUTURE_STEPS, "a l'atles hi ha el passat, l'ara i el futur");
check(encodeDbz(0) === 0 && encodeDbz(4.9) === 0 && encodeDbz(20) === 60 && encodeDbz(99) === 255, 'el byte de la intensitat');
check(encodeMotion(0) === 128 && (encodeMotion(-3) - 128) / MOTION_SCALE === -3, 'el byte del moviment');
check(keyOf(Date.UTC(2026, 10, 28, 23, 5) / 1000) === '2026/11/28/OPERA/COMP/OPERA@20261128T2305@0@DBZH.tiff', "l'adreça del fitxer");

console.log('\nEls ecos fixos');
const W = 120;
const map = { n: 0, freq: new Float32Array(W * W) };
const scene = (k: number): Float32Array => {
  const d = new Float32Array(W * W);
  for (const [x, y] of [[30, 30], [31, 30], [30, 31], [31, 31], [32, 31]]) d[y * W + x] = 28;      // un parc eòlic
  for (let i = 0; i < 12; i++) d[(80 + Math.floor(i / 4)) * W + ((5 + k * 2) % 100) + (i % 4)] = 32; // un ruixat que es mou
  return d;
};
for (let k = 0; k < 40; k++) learnClutter(map, smallBlobs(scene(k), W, W));
check(map.n > MIN_SEEN, 'hi ha prou imatges per jutjar');
const d = scene(40);
removeClutter(d, W, W, map, smallBlobs(d, W, W));
check(d[30 * W + 30] === 0, 'el parc eòlic se\'n va');
check(d.filter((x) => x === 32).length === 12, 'el ruixat petit que es mou es queda sencer');
const front = scene(41);
for (let y = 20; y < 60; y++) for (let x = 20; x < 60; x++) front[y * W + x] = Math.max(front[y * W + x], 25);
const before = front.filter((x) => x > 0).length;
removeClutter(front, W, W, map, smallBlobs(front, W, W));
check(front.filter((x) => x > 0).length === before, 'i dins d\'un front no es toca res');
const spike = new Float32Array(W * W);
spike[60 * W + 60] = 61;
removeClutter(spike, W, W, { n: 0, freq: new Float32Array(W * W) }, smallBlobs(spike, W, W));
check(spike[60 * W + 60] === 0, 'un punt sol de 61 dBZ se\'n va sense haver de comptar res');

console.log('\nEl color');
check(rainColor(0)[3] === 0 && rainColor(RAIN_DBZ - 5)[3] === 0, 'el soroll no es pinta');
check(rainColor(RAIN_DBZ).join() === '136,221,238,255', 'el primer color opac és el de sempre');
check(rainColor(40).join() === '255,170,0,255', 'el taronja, a 40 dBZ');
check(rainColor(85)[3] === 255, "i per dalt no s'acaba");

console.log('\nEl que es diu a la fitxa');
const series = (s: string, level = 1) => [...s].map((c) => c + (c === '0' ? 0 : level)).join('');
const say = (s: string, level?: number) => {
  const v = verdictOf(series(s.padEnd(25, '0'), level));
  return v ? `${v.kind}/${v.start}/${v.end ?? '-'}/${v.level}` : 'res';
};
check(say('') === 'res', 'sense pluja no es diu res');
check(say('000300') === 'res', 'un sol pas fregant no és pluja');
check(say('9999') === 'now/0/4/1', "plou, i es veu quan s'atura");
check(say('9999000088') === 'now/0/-/1', 'si torna a ploure, no es diu cap final');
check(say('0004789999', 3) === 'sure/3/10/3', '«plourà» comença per la vora i porta la intensitat');
check(say('00044') === 'maybe/3/5/1', "amb la meitat del cercle, «és possible»");
check(say('0'.repeat(7) + '999999') === 'maybe/7/-/1', 'més enllà de mitja hora no es diu mai «plourà»');
check(say('0'.repeat(6) + '999999') === 'sure/6/12/1', 'a mitja hora, encara sí');
check(say('0'.repeat(13) + '999999') === 'res', "més enllà d'una hora no es diu res");
const wetBlock = (x0: number): Field => {
  const f = { w: 100, h: 100, d: new Float32Array(10_000) };
  for (let y = 45; y < 56; y++) for (let x = x0; x < x0 + 10; x++) f.d[y * 100 + x] = 30;
  return f;
};
const to = nearestRain(solidRain(wetBlock(70)), 100, 100, 50, 50, 1);
check(to?.km === 20 && to.deg === 90, "la pluja a la dreta és a l'est, a vint quilòmetres");
check(nearestRain(solidRain(wetBlock(85)), 100, 100, 50, 50, 1) === null, 'a més de trenta no es diu');
check(nearestRain(solidRain(dot(10, 10)), 30, 30, 12, 10, 1) === null, 'un píxel sol no és pluja a prop');
check(seriesOf([wetBlock(45), wetBlock(45)], 50, 50) === 'a2a2', 'la sèrie: tot el cercle i moderada');
check(seriesOf([dry, dry], 50, 50) === null, 'un punt sec no es publica');

if (bad) { console.error(`\n${bad} errors`); process.exit(1); }
console.log('\nTot bé.');
