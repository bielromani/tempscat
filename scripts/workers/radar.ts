/**
 * Worker · radar de precipitación (RainViewer).
 *
 * ## Por qué el servidor se descarga las teselas
 *
 * Lo fácil sería poner las URL de RainViewer en el HTML y que las pidiera el
 * navegador. No se hace, por tres razones que en este proyecto pesan más que la
 * comodidad:
 *
 *  1. **El principio rector**: ninguna visita dispara una llamada a una API
 *     externa. Si la dispara el navegador del usuario en vez del servidor, el
 *     principio se ha roto igual — solo que ahora el consumo no se puede medir
 *     ni limitar, y depende de cuánta gente entre.
 *  2. **Privacidad**: hotlinkear teselas manda la IP de cada visitante a un
 *     tercero que el visitante no ha elegido.
 *  3. **Cuota**: cuatro teselas por marco son 6 KB. Descargarlas una vez cada
 *     diez minutos cuesta lo mismo con diez visitas que con diez mil.
 *
 * ## La rejilla, y el techo del zoom 7
 *
 * **El tilecache público de RainViewer solo sirve hasta el zoom 7.** Del 8 en
 * adelante devuelve un PNG que dice «Zoom Level Not Supported» — con código 200,
 * así que no falla nada: se descarga, se guarda y se pinta. Se detecta porque
 * dos teselas contiguas salen byte a byte idénticas.
 *
 * Con teselas de 512 px, el zoom 7 da la densidad de píxeles del 8: cuatro
 * teselas cubren Catalunya a unos 460 m por píxel. Es más de lo que el radar
 * resuelve de verdad (~1 km), así que no se pierde nada.
 *
 * Cadencia recomendada: cada 10 min, que es la del propio radar.
 *
 * Salida: data/cache/radar.json + data/cache/radar/<marca>/<z>_<x>_<y>.png
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { fetchWithRetry, throttledMap } from '../lib/http.ts';
import {
  CACHE, DAILY_LIMITS, QuotaGuard, markForPublish, publish, recordFreshness, reportFailure, syncState, writeSnapshot,
} from '../lib/store.ts';
import { CATALUNYA_BBOX, project, tileGrid, type TileGrid } from '../../src/lib/mercator.ts';
import { HERE_KM, NEAR_KM, RADAR_NOW_SHARD, pixelDbz, type RadarNow } from '../../src/lib/radar-now.ts';
import { nearestRain, solidRain } from '../../src/lib/rain-soon.ts';
import { build } from '../lib/paths.ts';

const API = 'https://api.rainviewer.com/public/weather-maps.json';

const Z = 7;
const TILE = 512;
/**
 * Esquema de color 2 (Universal Blue) y opciones 1_1 (suavizado + nieve
 * diferenciada). El 2 es el único de la lista que mantiene el mismo tono en
 * fondo claro y oscuro; los de escala arco iris se vuelven ilegibles sobre el
 * papel oscuro del tema.
 */
const COLOR = 2;
const OPTIONS = '1_1';

/**
 * Marcos pasados que se conservan: **todos los que da RainViewer**.
 *
 * Eran siete —una hora— y bastaban mientras el mapa se mirara marco a marco.
 * Para animarlo hacen falta los trece: dos horas en pasos de diez minutos, que
 * es lo que la API pública publica y lo que permite ver de dónde viene una
 * tormenta y hacia dónde va.
 *
 * No cuesta prácticamente nada: cuatro teselas de 2 kB por marco, y en cada
 * vuelta solo se baja el marco nuevo.
 */
const PAST_FRAMES = 13;

/**
 * Si un marc és el cartell de «Zoom Level Not Supported» i no el radar.
 *
 * RainViewer el torna amb un 200 i tipus image/png. Abans es reconeixia per la
 * mida —1.370 o 3.269 bytes— i **una tessel·la sense pluja és transparent del
 * tot i pesa sempre el mateix**, que va coincidir amb una d'aquelles mides: el
 * 14 i el 25 d'octubre i l'1 de novembre de 2026 el worker va petar a mitjanit
 * i va enviar un «Run failed» per un radar correcte i sec. (Una tessel·la seca
 * de 512 px fa 1.096 bytes el novembre de 2026; el cartell, 3.269.)
 *
 * El que distingeix el cartell és que és **el mateix fitxer per a totes les
 * tessel·les i porta text**, o sigui píxels opacs. Tessel·les iguals però
 * transparents són una nit seca; iguals amb tinta no poden ser pluja, perquè
 * la pluja no cau igual a quatre llocs. Amb una sola tessel·la nova no es pot
 * dir res, i es dona per bona.
 */
async function isBanner(bufs: Buffer[]): Promise<boolean> {
  if (bufs.length < 2 || !bufs.every((b) => b.equals(bufs[0]))) return false;
  const alpha = (await sharp(bufs[0]).ensureAlpha().stats()).channels[3];
  return alpha.max > 0;
}

interface RainViewerMaps {
  version: string;
  generated: number;
  host: string;
  radar: {
    past: Array<{ time: number; path: string }>;
    nowcast: Array<{ time: number; path: string }>;
  };
}

export interface RadarFrame {
  /** Marca de tiempo Unix, que también es el nombre de la carpeta. */
  time: number;
  /** Instante en hora local de Madrid, ya formateado como la serie de predicción. */
  local: string;
  /** El nowcast es predicción a muy corto plazo, no observación. Se etiqueta distinto. */
  kind: 'past' | 'nowcast';
}

export interface RadarData {
  frames: RadarFrame[];
  grid: TileGrid;
  colorScheme: number;
  /** Teselas que componen cada marco, en orden de lectura. */
  tiles: Array<{ x: number; y: number }>;
}

const RADAR_DIR = join(CACHE, 'radar');

/** Hora local de Madrid en el mismo formato que las series de Open-Meteo. */
function toLocal(unix: number): string {
  return new Date(unix * 1000)
    .toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' })
    .replace(' ', 'T')
    .slice(0, 16);
}

/**
 * Per a cada punt de predicció, la pluja que el radar hi veu ara. Les fitxes
 * la fan servir per contrastar el cel de l'hora en curs (`src/lib/radar-now.ts`).
 *
 * Es mira a les tessel·les ja desades: els marcs passats no canvien mai, i a
 * Actions, on el disc arrenca buit, aquesta mateixa volta les acaba d'escriure.
 * Només es desen els punts amb pluja a prop, així que un dia sec el fitxer va
 * gairebé buit.
 */
async function radarNowOf(frames: number[], grid: TileGrid, tiles: Array<{ x: number; y: number }>): Promise<RadarNow> {
  const points = JSON.parse(readFileSync(build('forecast-points.json'), 'utf8')) as Array<{ id: string; lat: number; lon: number }>;

  // Un mosaic de dBZ per marc: un byte per píxel, zero on no plou.
  const mosaics: Uint8Array[] = [];
  for (const time of frames) {
    const m = new Uint8Array(grid.width * grid.height);
    for (const t of tiles) {
      const file = join(RADAR_DIR, String(time), `${Z}_${t.x}_${t.y}.png`);
      const { data, info } = await sharp(readFileSync(file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const ox = (t.x - grid.x0) * TILE;
      const oy = (t.y - grid.y0) * TILE;
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          const i = (y * info.width + x) * 4;
          if (data[i + 3] === 0) continue;
          m[(oy + y) * grid.width + ox + x] = pixelDbz(data[i], data[i + 1], data[i + 2], data[i + 3]);
        }
      }
    }
    mosaics.push(m);
  }

  const maxWithin = (m: Uint8Array, cx: number, cy: number, r: number): number => {
    let best = 0;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
      const y = Math.round(cy) + dy;
      if (y < 0 || y >= grid.height) continue;
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const x = Math.round(cx) + dx;
        if (x < 0 || x >= grid.width) continue;
        const v = m[y * grid.width + x];
        if (v > best) best = v;
      }
    }
    return best;
  };

  const solid = solidRain({ w: grid.width, h: grid.height, d: mosaics[mosaics.length - 1] });
  const around: NonNullable<RadarNow['around']> = {};
  const out: RadarNow['points'] = {};
  for (const p of points) {
    const [cx, cy] = project(grid, p.lon, p.lat);
    // Quilòmetres per píxel a aquesta latitud.
    const kmPx = (40075 * Math.cos((p.lat * Math.PI) / 180)) / (2 ** Z * TILE);
    const closest = nearestRain(solid, grid.width, grid.height, cx, cy, kmPx);
    if (closest) around[p.id] = [closest.km, closest.deg];
    const near = Math.max(...mosaics.map((m) => maxWithin(m, cx, cy, NEAR_KM / kmPx)));
    if (!near) continue;
    const here = maxWithin(mosaics[mosaics.length - 1], cx, cy, HERE_KM / kmPx);
    out[p.id] = [near, here];
  }
  return { at: new Date(frames[frames.length - 1] * 1000).toISOString(), frames: frames.length, points: out, around };
}

async function main() {
  // El comptador de quota i el registre de frescor viuen al magatzem:
  // sense això, cada execució automàtica començaria de zero i en
  // publicaria un amb una sola entrada. Abans de construir el guardià.
  await syncState('radar');
  const quota = new QuotaGuard(DAILY_LIMITS);
  const started = Date.now();

  const res = await fetchWithRetry(API, { retries: 3, timeoutMs: 30_000 });
  const maps = (await res.json()) as RainViewerMaps;
  quota.spend('rainviewer', 1);

  const past = maps.radar?.past ?? [];
  const nowcast = maps.radar?.nowcast ?? [];
  if (!past.length) throw new Error('RainViewer no ha retornat cap marc de radar.');

  const selected = [
    ...past.slice(-PAST_FRAMES).map((f) => ({ ...f, kind: 'past' as const })),
    ...nowcast.map((f) => ({ ...f, kind: 'nowcast' as const })),
  ];

  const grid = tileGrid(CATALUNYA_BBOX, Z, TILE);
  const tiles: Array<{ x: number; y: number }> = [];
  for (let y = grid.y0; y <= grid.y1; y++) {
    for (let x = grid.x0; x <= grid.x1; x++) tiles.push({ x, y });
  }

  console.log(`Marcs: ${past.length} passats (se’n guarden ${Math.min(PAST_FRAMES, past.length)}) · ${nowcast.length} de nowcast`);
  console.log(`Rejilla: zoom ${Z}, ${tiles.length} tessel·les de ${TILE} px → mosaic de ${grid.width}×${grid.height}`);
  console.log(`Cobreix ${grid.south.toFixed(2)}–${grid.north.toFixed(2)}° N, ${grid.west.toFixed(2)}–${grid.east.toFixed(2)}° E`);
  console.log(`Total: ${selected.length * tiles.length} tessel·les a baixar\n`);

  mkdirSync(RADAR_DIR, { recursive: true });

  let bytes = 0;
  let downloaded = 0;
  let skipped = 0;

  for (const frame of selected) {
    const dir = join(RADAR_DIR, String(frame.time));
    mkdirSync(dir, { recursive: true });

    const fresh: Array<{ dest: string; rel: string; buf: Buffer }> = [];
    await throttledMap(tiles, async (t) => {
      const dest = join(dir, `${Z}_${t.x}_${t.y}.png`);
      const rel = `radar/${frame.time}/${Z}_${t.x}_${t.y}.png`;
      /*
       * Los marcos pasados no cambian nunca: una vez bajado, el fichero es
       * definitivo. Sin esta comprobación, cada ejecución rebajaría las siete
       * horas de historia entera cada diez minutos.
       *
       * Y tampoco se vuelven a subir. Durante un tiempo sí —por miedo a que la
       * primera vez que se encendiera el almacén las teselas que ya estaban en
       * disco no llegaran nunca— y eran **4.032 subidas diarias de ficheros
       * idénticos**, dos tercios de todo lo que este proyecto escribe. Con un
       * almacén que cobra por operación y no por bytes, eso pasa de ser gratis
       * a ser la partida más cara.
       *
       * El hueco que tapábamos lo tapa ahora `npm run store:sync`, que sube
       * todo lo que hay en `data/cache/` de una vez. Es lo que hay que hacer al
       * estrenar almacén, y solo entonces.
       */
      if (existsSync(dest)) { skipped++; return; }

      const url = `${maps.host}${frame.path}/${TILE}/${Z}/${t.x}/${t.y}/${COLOR}/${OPTIONS}.png`;
      const r = await fetchWithRetry(url, { retries: 3, timeoutMs: 30_000 });
      fresh.push({ dest, rel, buf: Buffer.from(await r.arrayBuffer()) });
      quota.spend('rainviewer', 1);
    }, { concurrency: 4, minIntervalMs: 60 });

    if (await isBanner(fresh.map((f) => f.buf))) {
      throw new Error(
        `RainViewer ha retornat la mateixa imatge per a les ${fresh.length} tessel·les del zoom ${Z}: `
        + 'és el cartell de zoom no suportat. El tilecache públic arriba al 7; si això salta, algú l’ha apujat.',
      );
    }
    // S'escriuen després de la comprovació: un cartell desat al disc es donaria per bo a la volta següent.
    for (const f of fresh) {
      writeFileSync(f.dest, f.buf);
      markForPublish(f.rel);
      bytes += f.buf.length;
      downloaded++;
    }

    process.stdout.write(`\r  ${downloaded} baixades · ${skipped} ja hi eren · ${(bytes / 1024).toFixed(0)} KB   `);
  }
  process.stdout.write('\n');

  // ── Purga ─────────────────────────────────────────────────────────────────
  // Sin esto el directorio crece indefinidamente: 144 marcos al día, cada uno
  // con cuatro teselas, son casi 600 ficheros diarios que nadie vuelve a mirar.
  const keep = new Set(selected.map((f) => String(f.time)));
  let removed = 0;
  for (const entry of readdirSync(RADAR_DIR, { withFileTypes: true })) {
    if (entry.isDirectory() && !keep.has(entry.name)) {
      rmSync(join(RADAR_DIR, entry.name), { recursive: true, force: true });
      removed++;
    }
  }
  if (removed) console.log(`Purgats ${removed} marcs antics`);

  const data: RadarData = {
    frames: selected.map((f) => ({ time: f.time, local: toLocal(f.time), kind: f.kind })),
    grid,
    colorScheme: COLOR,
    tiles,
  };

  const newest = selected[selected.length - 1];
  writeSnapshot('radar', 'RainViewer', data, new Date(newest.time * 1000).toISOString());

  // Els dos últims marcs observats: vint minuts, perquè un ruixat que acaba de
  // passar no es doni per sec.
  const lastTwo = selected.filter((f) => f.kind === 'past').slice(-2).map((f) => f.time);
  const now = await radarNowOf(lastTwo, grid, tiles);
  writeSnapshot(RADAR_NOW_SHARD, 'RainViewer', now, now.at);
  console.log(`Radar d'ara: ${Object.keys(now.points).length} punts de predicció amb pluja a menys de ${NEAR_KM} km`);
  recordFreshness({
    source: 'radar',
    lastSuccessAt: new Date().toISOString(),
    // El más reciente **observado**, no el nowcast: presentar una predicción a
    // 30 minutos como si fuera la última imagen del radar sería mentir sobre la
    // frescura, que es justo lo que este registro existe para evitar.
    lastDataTs: new Date((past.at(-1)?.time ?? newest.time) * 1000).toISOString(),
    stalenessLimitMin: 40,
    rows: selected.length,
    apiCalls: downloaded + 1,
  });

  const last = data.frames.filter((f) => f.kind === 'past').at(-1);
  console.log(`\nÚltima imatge del radar: ${last?.local ?? '—'} (hora local)`);
  if (nowcast.length) console.log(`Nowcast fins a ${data.frames.at(-1)?.local}`);
  console.log(`→ data/cache/radar.json + ${selected.length} marcs (${((Date.now() - started) / 1000).toFixed(1)} s)`);

  const pub = await publish();
  if (!pub.skipped) {
    console.log(`Publicat a l'emmagatzematge: ${pub.uploaded} fitxers · ${(pub.bytes / 1048576).toFixed(1)} MB`);
  }
}

main().catch((err) => reportFailure({
  source: 'radar', lastSuccessAt: '', lastDataTs: null,
    stalenessLimitMin: 40, rows: 0, apiCalls: 0,
}, err));

