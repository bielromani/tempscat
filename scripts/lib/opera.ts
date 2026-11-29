/**
 * El radar europeu obert: la composició CIRRUS d'OPERA (EUMETNET).
 *
 * Un quilòmetre, cada cinc minuts, CC BY 4.0 i sense clau. Es publica com un
 * GeoTIFF «optimitzat per al núvol»: partit en rajoles de 512 px que es poden
 * demanar per separat, així que de tres megues se'n baixa una part.
 *
 * ## Per què no hi ha cap llibreria de GeoTIFF
 *
 * Perquè d'aquest fitxer en calen deu etiquetes i un `inflate`. El format es
 * comprova sencer en obrir-lo i, si un dia canvia, llança: llegir-lo amb les
 * mides velles donaria una pluja desplaçada i res no semblaria trencat.
 *
 * ## El màxim de la columna
 *
 * Cada píxel és el **màxim** de totes les alçades. Veu la pluja abans que
 * arribi a terra i n'ensenya una mica més de la que cau: per això el llindar
 * de «plou» és de 15 dBZ i no més avall.
 */
import { inflateSync } from 'node:zlib';
import { fetchWithRetry } from './http.ts';
import { CALC, latOf, lonOf, MIN_DBZ } from '../../src/lib/radar-grid.ts';
import type { Field } from '../../src/lib/nowcast.ts';

/*
 * El primer és el que EUMETNET anomena «de reserva», i és on són les
 * composicions: el principal no en tenia cap el 29 de novembre de 2026. Es
 * proven per ordre.
 */
const BASES = [
  'https://object-store.os-api.cci1.ecmwf.int/openradar-24h-backup',
  'https://s3.waw3-1.cloudferro.com/openradar-24h',
];

const W = 3800;
const H = 4400;
const TILE = 512;
/** Els bytes de davant del fitxer on hi ha totes les etiquetes. */
const HEAD = 65_536;

/** De graus a columna i fila de la composició: azimutal equivalent de Lambert sobre WGS84. */
export function laea(lon: number, lat: number): [number, number] {
  const a = 6378137;
  const e2 = 0.00669437999014;
  const e = Math.sqrt(e2);
  const rad = Math.PI / 180;
  const q = (phi: number) => {
    const s = Math.sin(phi);
    return (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e));
  };
  const phi1 = 55 * rad;
  const qp = q(Math.PI / 2);
  const rq = a * Math.sqrt(qp / 2);
  const b1 = Math.asin(q(phi1) / qp);
  const m1 = Math.cos(phi1) / Math.sqrt(1 - e2 * Math.sin(phi1) ** 2);
  const d = (a * m1) / (rq * Math.cos(b1));
  const beta = Math.asin(q(lat * rad) / qp);
  const dl = (lon - 10) * rad;
  const b = rq * Math.sqrt(2 / (1 + Math.sin(b1) * Math.sin(beta) + Math.cos(b1) * Math.cos(beta) * Math.cos(dl)));
  const x = b * d * Math.cos(beta) * Math.sin(dl);
  const y = (b / d) * (Math.cos(b1) * Math.sin(beta) - Math.sin(b1) * Math.cos(beta) * Math.cos(dl));
  return [(x + 1_950_000) / 1000, (2_100_000 - y) / 1000];
}

export function keyOf(time: number): string {
  const iso = new Date(time * 1000).toISOString();
  const day = iso.slice(0, 10);
  return `${day.replace(/-/g, '/')}/OPERA/COMP/OPERA@${day.replace(/-/g, '')}T${iso.slice(11, 13)}${iso.slice(14, 16)}@0@DBZH.tiff`;
}

async function range(url: string, from: number, length: number): Promise<Buffer | null> {
  const res = await fetchWithRetry(url, {
    retries: 2,
    timeoutMs: 30_000,
    passStatus: [403, 404],
    headers: { Range: `bytes=${from}-${from + length - 1}` },
  });
  if (res.status === 404 || res.status === 403) return null;
  if (res.status !== 206) throw new Error(`OPERA: s'esperava un tros i ha tornat HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** L'etiquetari del primer pla del TIFF. Els altres són el mateix en petit. */
function tags(head: Buffer): Map<number, number[]> {
  if (head.toString('latin1', 0, 2) !== 'II' || head.readUInt16LE(2) !== 42) throw new Error('OPERA: no és un TIFF clàssic');
  const ifd = head.readUInt32LE(4);
  const size: Record<number, number> = { 1: 1, 3: 2, 4: 4, 12: 8 };
  const out = new Map<number, number[]>();
  for (let i = 0; i < head.readUInt16LE(ifd); i++) {
    const p = ifd + 2 + i * 12;
    const type = head.readUInt16LE(p + 2);
    const count = head.readUInt32LE(p + 4);
    const n = size[type];
    if (!n) continue;
    const at = n * count <= 4 ? p + 8 : head.readUInt32LE(p + 8);
    if (at + n * count > head.length) throw new Error('OPERA: la capçalera del TIFF no hi cap');
    out.set(head.readUInt16LE(p), Array.from({ length: count }, (_, k) => {
      const o = at + k * n;
      if (type === 12) return head.readDoubleLE(o);
      if (type === 4) return head.readUInt32LE(o);
      return type === 3 ? head.readUInt16LE(o) : head[o];
    }));
  }
  return out;
}

/** D'on surt cada píxel de la graella de càlcul. Es calcula un cop per volta. */
let table: { cols: Uint16Array; rows: Uint16Array; tiles: Array<[number, number]> } | null = null;

function lookup() {
  if (table) return table;
  const cols = new Uint16Array(CALC.w * CALC.h);
  const rows = new Uint16Array(CALC.w * CALC.h);
  const seen = new Set<number>();
  for (let y = 0; y < CALC.h; y++) {
    const lat = latOf(CALC.y0 + y + 0.5);
    for (let x = 0; x < CALC.w; x++) {
      const [c, r] = laea(lonOf(CALC.x0 + x + 0.5), lat);
      if (c < 0 || r < 0 || c >= W || r >= H) throw new Error('OPERA: la graella surt de la composició');
      const i = y * CALC.w + x;
      cols[i] = Math.floor(c);
      rows[i] = Math.floor(r);
      seen.add(Math.floor(r / TILE) * 1000 + Math.floor(c / TILE));
    }
  }
  table = { cols, rows, tiles: [...seen].map((s) => [s % 1000, Math.floor(s / 1000)]) };
  return table;
}

/**
 * La composició d'un instant, posada a la nostra graella. `null` si no s'ha
 * publicat (o encara no).
 */
export async function operaFrame(time: number): Promise<Field | null> {
  for (const base of BASES) {
    const url = `${base}/${keyOf(time)}`;
    const head = await range(url, 0, HEAD);
    if (!head) continue;

    const t = tags(head);
    const is = (tag: number, ...want: number[]) => {
      const got = t.get(tag);
      if (!got || want.some((v, i) => !(Math.abs(got[i] - v) < 0.01))) {
        throw new Error(`OPERA: l'etiqueta ${tag} del TIFF val ${got?.slice(0, 4)} i s'esperava ${want}`);
      }
    };
    is(256, W); is(257, H); is(322, TILE); is(323, TILE);
    is(258, 32, 32); is(339, 3, 3); is(277, 2); is(284, 1); is(259, 8);
    is(33550, 1000, 1000); is(33922, 0, 0, 0, 0, 0);
    is(34736, 55, 10, 1_950_000, -2_100_000);

    const { cols, rows, tiles } = lookup();
    const offsets = t.get(324)!;
    const counts = t.get(325)!;
    const across = Math.ceil(W / TILE);
    const data = new Map<number, Float32Array>();
    await Promise.all(tiles.map(async ([tx, ty]) => {
      const i = ty * across + tx;
      if (!counts[i]) return;
      const raw = await range(url, offsets[i], counts[i]);
      if (!raw) throw new Error('OPERA: una rajola ha desaparegut mentre es baixava');
      const px = inflateSync(raw);
      if (px.length !== TILE * TILE * 8) throw new Error(`OPERA: una rajola fa ${px.length} bytes`);
      data.set(i, new Float32Array(px.buffer.slice(px.byteOffset, px.byteOffset + px.length)));
    }));

    const d = new Float32Array(CALC.w * CALC.h);
    for (let i = 0; i < d.length; i++) {
      const c = cols[i];
      const r = rows[i];
      const tile = data.get(Math.floor(r / TILE) * across + Math.floor(c / TILE));
      // Dues mostres per píxel: la reflectivitat i la seva qualitat.
      const v = tile ? tile[((r % TILE) * TILE + (c % TILE)) * 2] : 0;
      // «Sense eco» i «sense radar» són valors enormes i negatius.
      d[i] = v >= MIN_DBZ && v < 100 ? v : 0;
    }
    return { w: CALC.w, h: CALC.h, d };
  }
  return null;
}
