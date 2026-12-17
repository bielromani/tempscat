/**
 * Worker · el radar europeu i la previsió de les dues hores següents.
 *
 * Cada volta baixa les imatges noves d'OPERA (`lib/opera.ts`), en treu els
 * ecos fixos (`src/lib/clutter.ts`), mesura cap on es mou la pluja i avança
 * l'última imatge dues hores (`src/lib/nowcast.ts`). El que publica és la
 * dada, no un dibuix: vegeu `src/lib/radar-grid.ts`.
 *
 * ## Es puntua sol, i sense desar cap previsió
 *
 * A cada volta torna a fer la previsió **com l'hauria feta fa dues hores**
 * —amb les imatges que hi havia llavors i cap de més— i la compara amb el que
 * ha vingut després, que ja es té. Al costat hi va la de deixar la pluja
 * quieta: una previsió que no la supera no serveix de res. Només compten les
 * voltes amb pluja al país; encertar que no plou en un dia de sol no és
 * encertar.
 *
 * ## La història va en un sol fitxer
 *
 * El disc d'Actions arrenca buit, i tornar a baixar trenta imatges a cada
 * volta serien cent megues. Es desen totes en un sol objecte comprimit, crues
 * —sense netejar—, perquè el mapa d'ecos fixos millora amb el temps i les ha
 * de poder tornar a mirar. Si l'objecte no hi és, es refà d'OPERA; si no es
 * pot llegir, es llança: no és el mateix.
 *
 * Sortida: `opera/index.json`, `opera/{a,m,i}/<instant>`, `opera/encert.json`,
 * `opera/historia.bin`, i el widget, `widget/radar.html`, quan canvia.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { fetchWithRetry, throttledMap } from '../lib/http.ts';
import { operaFrame } from '../lib/opera.ts';
import { putObject, s3Config, type S3Config } from '../lib/s3.ts';
import { RADAR_WIDGET_KEY, RADAR_WIDGET_URL, radarWidgetHtml } from '../../src/lib/radar-widget.ts';
import { s3Fetch } from '../../src/lib/s3-sign.ts';
import {
  CACHE, markForPublish, publish, pullSnapshot, recordFreshness, reportFailure, syncState, writeSnapshot,
} from '../lib/store.ts';
import { learnClutter, removeClutter, smallBlobs, type ClutterMap } from '../../src/lib/clutter.ts';
import { contingency, extrapolate, motion, sampleAt, type Field, type Flow } from '../../src/lib/nowcast.ts';
import {
  nearestRain, OPERA_POINTS, seriesOf, shareAt, solidRain, verdictOf, type OperaPoints,
} from '../../src/lib/rain-soon.ts';
import { build } from '../lib/paths.ts';
import { rainColor } from '../../src/lib/radar-now.ts';
import {
  ATLAS_COLS, ATLAS_FRAMES, ATLAS_ROWS, CALC, DBZ_SCALE, FUTURE_STEPS, MOTIONS, MOTION_EVERY, MOTION_FRAMES,
  MOTION_PX, OPERA_DIR, OPERA_INDEX, OPERA_SCORES, PAST_STEPS, STEP_S, VIEW, WORLD_PX, encodeDbz, encodeMotion, pxOf, pyOf,
  type MercGrid, type OperaIndex, type OperaScores, type Tally,
} from '../../src/lib/radar-grid.ts';

const SOURCE = 'EUMETNET OPERA';
const FRESHNESS = 'radar-nowcast';
const STALE_MIN = 45;
const HISTORY = `${OPERA_DIR}/historia.bin`;
/** Imatges que fan falta: dues hores i les d'abans que mesuren el moviment d'ara fa dues hores. */
const KEEP = PAST_STEPS + MOTION_FRAMES;
/** Fins on es busca l'última imatge publicada. */
const LOOK_BACK = 12;
/** Els fitxers d'una volta s'esborren quan ja ningú pot tenir una pàgina que els demani. */
const ALIVE_S = 3 * 3600;

/** On es puntua: Catalunya amb una mica de marge. */
const SCORE_BOX = { west: 0.1, east: 3.4, south: 40.5, north: 42.95 };
const LEADS = [3, 6, 12, 18, 24];
const THRESHOLDS = [15, 30];
/** Píxels de tolerància: uns cinc quilòmetres. */
const TOLERANCE = 5;
/** Píxels de pluja al país perquè una volta compti: uns 150 km². */
const MIN_RAIN_PX = 150;

interface History {
  /** Instants, del més vell al més nou, i la imatge crua de cadascun. */
  frames: Map<number, Uint8Array>;
  clutter: ClutterMap;
  /** Instants publicats, per esborrar-ne els fitxers. */
  published: number[];
}

const N = CALC.w * CALC.h;
/** Quilòmetres per píxel a la latitud de Catalunya. */
const KM_PX = (40_075 * Math.cos((41.7 * Math.PI) / 180)) / WORLD_PX;

function packHistory(h: History): Buffer {
  const times = [...h.frames.keys()].sort((a, b) => a - b);
  const meta = Buffer.from(JSON.stringify({
    w: CALC.w, h: CALC.h, x0: CALC.x0, y0: CALC.y0, times, n: h.clutter.n, published: h.published,
  }));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(meta.length);
  const freq = Buffer.from(Uint16Array.from(h.clutter.freq, (f) => Math.round(f * 65_535)).buffer);
  return gzipSync(Buffer.concat([len, meta, freq, ...times.map((t) => h.frames.get(t)!)]), { level: 6 });
}

function unpackHistory(gz: Buffer): History | null {
  const b = gunzipSync(gz);
  const len = b.readUInt32LE(0);
  const meta = JSON.parse(b.toString('utf8', 4, 4 + len)) as {
    w: number; h: number; x0: number; y0: number; times: number[]; n: number; published: number[];
  };
  // Amb una altra graella no val res del que hi ha: es refà d'OPERA.
  if (meta.w !== CALC.w || meta.h !== CALC.h || meta.x0 !== CALC.x0 || meta.y0 !== CALC.y0) return null;
  let o = 4 + len;
  const freq = new Float32Array(N);
  for (let i = 0; i < N; i++) freq[i] = b.readUInt16LE(o + i * 2) / 65_535;
  o += N * 2;
  const frames = new Map<number, Uint8Array>();
  for (const t of meta.times) {
    frames.set(t, Uint8Array.from(b.subarray(o, o + N)));
    o += N;
  }
  return { frames, clutter: { n: meta.n, freq }, published: meta.published };
}

async function pullHistory(): Promise<History> {
  const empty = (): History => ({ frames: new Map(), clutter: { n: 0, freq: new Float32Array(N) }, published: [] });
  const base = process.env.DATA_BASE_URL?.replace(/[/]$/, '');
  if (!base) {
    const p = join(CACHE, HISTORY);
    return existsSync(p) ? unpackHistory(readFileSync(p)) ?? empty() : empty();
  }
  const res = await fetchWithRetry(`${base}/${HISTORY}`, { retries: 3, timeoutMs: 30_000, passStatus: [404] });
  if (res.status === 404) return empty();
  return unpackHistory(Buffer.from(await res.arrayBuffer())) ?? empty();
}

function save(rel: string, body: Uint8Array) {
  const dest = join(CACHE, rel);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, body);
  markForPublish(rel);
}

/** Els punts de predicció, amb el seu píxel a la graella de càlcul. */
const POINTS = (JSON.parse(readFileSync(build('forecast-points.json'), 'utf8')) as Array<{ id: string; lat: number; lon: number }>)
  .map((p) => ({ id: p.id, x: pxOf(p.lon) - CALC.x0 - 0.5, y: pyOf(p.lat) - CALC.y0 - 0.5 }));

/** Un retall d'un camp de càlcul. */
function crop(f: Field, g: MercGrid): Field {
  const out = new Float32Array(g.w * g.h);
  for (let y = 0; y < g.h; y++) {
    const from = (g.y0 - CALC.y0 + y) * CALC.w + (g.x0 - CALC.x0);
    out.set(f.d.subarray(from, from + g.w), y * g.w);
  }
  return { w: g.w, h: g.h, d: out };
}

const SCORE_GRID: MercGrid = (() => {
  const x0 = Math.floor(pxOf(SCORE_BOX.west));
  const y0 = Math.floor(pyOf(SCORE_BOX.north));
  return { x0, y0, w: Math.ceil(pxOf(SCORE_BOX.east)) - x0, h: Math.ceil(pyOf(SCORE_BOX.south)) - y0 };
})();

async function atlasOf(frames: Field[]): Promise<Buffer> {
  const W = ATLAS_COLS * VIEW.w;
  const px = Buffer.alloc(W * ATLAS_ROWS * VIEW.h);
  frames.forEach((f, k) => {
    const v = crop(f, VIEW);
    const ox = (k % ATLAS_COLS) * VIEW.w;
    const oy = Math.floor(k / ATLAS_COLS) * VIEW.h;
    for (let y = 0; y < VIEW.h; y++) {
      for (let x = 0; x < VIEW.w; x++) px[(oy + y) * W + ox + x] = encodeDbz(v.d[y * VIEW.w + x]);
    }
  });
  /*
   * Amb pèrdua, i mesurada: amb mig mapa ple de pluja, sense pèrdua són 2,2 MB
   * i així 0,4, amb un error mitjà d'1,3 dBZ, que és menys d'un graó de color.
   * Els números exactes no es llegeixen mai d'aquí.
   */
  return sharp(px, { raw: { width: W, height: ATLAS_ROWS * VIEW.h, channels: 1 } })
    .toColourspace('b-w').webp({ quality: 60, effort: 4 }).toBuffer();
}

/** Els moviments, un sota l'altre, retallats a la finestra visible. */
async function motionImage(flows: Flow[]): Promise<Buffer> {
  const w = VIEW.w / MOTION_PX;
  const h = VIEW.h / MOTION_PX;
  const px = Buffer.alloc(w * h * flows.length * 3);
  flows.forEach((f, k) => {
    const u: Field = { w: f.w, h: f.h, d: f.u };
    const v: Field = { w: f.w, h: f.h, d: f.v };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const fx = ((VIEW.x0 - CALC.x0 + (x + 0.5) * MOTION_PX) / CALC.w) * f.w - 0.5;
        const fy = ((VIEW.y0 - CALC.y0 + (y + 0.5) * MOTION_PX) / CALC.h) * f.h - 0.5;
        const o = ((k * h + y) * w + x) * 3;
        px[o] = encodeMotion(sampleAt(u, fx, fy));
        px[o + 1] = encodeMotion(sampleAt(v, fx, fy));
        px[o + 2] = 128;
      }
    }
  });
  return sharp(px, { raw: { width: w, height: h * flows.length, channels: 3 } }).png().toBuffer();
}

/** L'última imatge ja pintada, per a qui no executa res. */
/** S'amplia la intensitat i no el color, com al mapa: a la fitxa, un píxel d'un quilòmetre es veuria quadrat. */
const STILL_SCALE = 3;

async function stillImage(f: Field): Promise<Buffer> {
  const v = crop(f, VIEW);
  const w = v.w * STILL_SCALE;
  const h = v.h * STILL_SCALE;
  const px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dbz = sampleAt(v, (x + 0.5) / STILL_SCALE - 0.5, (y + 0.5) / STILL_SCALE - 0.5);
      px.set(rainColor(dbz), (y * w + x) * 4);
    }
  }
  return sharp(px, { raw: { width: w, height: h, channels: 4 } }).png({ palette: true }).toBuffer();
}

/**
 * El widget del radar (`src/lib/radar-widget.ts`): un HTML fix que es puja només
 * quan canvia. Es compara amb **el publicat**, no amb el disc, que a Actions
 * arrenca buit; la consulta del final se salta la memòria cau de Cloudflare.
 * Si falla no passa res: el radar ja s'ha publicat i el widget d'abans funciona.
 */
async function publishWidget(cfg: S3Config): Promise<void> {
  const map = JSON.parse(readFileSync(build('geo', 'comarques-map.json'), 'utf8'));
  // El color de cada byte de l'atles, el mateix que pinta `/radar`.
  const lut = new Uint8Array(1024);
  for (let b = 1; b < 256; b++) lut.set(rainColor(b / DBZ_SCALE), b * 4);
  const html = radarWidgetHtml(map, VIEW, WORLD_PX, { cols: ATLAS_COLS, now: PAST_STEPS, step: STEP_S, lut });
  const live = await fetch(`${RADAR_WIDGET_URL}?v=${Date.now()}`).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  if (live === html) return;
  await putObject(cfg, RADAR_WIDGET_KEY, Buffer.from(html), { contentType: 'text/html; charset=utf-8', cacheSeconds: 300 });
  console.log(`Widget del radar pujat: ${Math.round(html.length / 1024)} kB`);
}

async function main() {
  await syncState(FRESHNESS);
  const started = Date.now();
  const history = await pullHistory();
  let calls = 0;

  // ── Les imatges noves ─────────────────────────────────────────────────────
  const last = Math.max(0, ...history.frames.keys());
  const nowStep = Math.floor(Date.now() / 1000 / STEP_S) * STEP_S;
  const raw = new Map<number, Field>();
  let time = 0;
  for (let k = 0; k < LOOK_BACK && !time; k++) {
    const t = nowStep - k * STEP_S;
    if (t <= last) break;
    const f = await operaFrame(t);
    calls++;
    if (f) { raw.set(t, f); time = t; }
  }
  if (!time) {
    /*
     * Cap imatge nova. Que una font no publiqui no és una avaria nostra: no es
     * torna a publicar res, la frescor envelleix sola i, quan passi del límit,
     * la pàgina torna al radar de reserva.
     */
    console.log(`OPERA no té cap imatge més nova que ${last ? new Date(last * 1000).toISOString() : '—'}.`);
    if (!last) throw new Error("OPERA no té cap imatge de l'última hora");
    if (Date.now() / 1000 - last > STALE_MIN * 60) throw new Error(`OPERA no publica des de ${new Date(last * 1000).toISOString()}`);
    return;
  }

  const times = Array.from({ length: KEEP }, (_, k) => time - (KEEP - 1 - k) * STEP_S);
  const wanted = times.filter((t) => !history.frames.has(t) && !raw.has(t));
  await throttledMap(wanted, async (t) => {
    const f = await operaFrame(t);
    calls++;
    if (f) raw.set(t, f);
  }, { concurrency: 3 });

  for (const t of [...raw.keys()].sort((a, b) => a - b)) {
    history.frames.set(t, Uint8Array.from(raw.get(t)!.d, encodeDbz));
  }
  for (const t of [...history.frames.keys()]) if (t < times[0]) history.frames.delete(t);

  // ── Els ecos fixos ────────────────────────────────────────────────────────
  const fields = new Map<number, Field>();
  const blobs = new Map<number, number[][]>();
  for (const t of times) {
    const b = history.frames.get(t);
    if (!b) continue;
    const f: Field = { w: CALC.w, h: CALC.h, d: Float32Array.from(b, (x) => x / DBZ_SCALE) };
    fields.set(t, f);
    blobs.set(t, smallBlobs(f.d, f.w, f.h));
    if (raw.has(t)) learnClutter(history.clutter, blobs.get(t)!);
  }
  let removed = 0;
  for (const [t, f] of fields) removed += removeClutter(f.d, f.w, f.h, history.clutter, blobs.get(t)!);

  // ── El moviment, ara i cada mitja hora de passat ──────────────────────────
  /*
   * Amb la ratxa seguida d'imatges que acaba a `end`. Un forat no s'omple: una
   * parella amb deu minuts entremig mesuraria el doble del moviment.
   */
  const motionAt = (end: number): Flow | null => {
    const run: Field[] = [];
    for (let k = 0; k < MOTION_FRAMES; k++) {
      const f = fields.get(end - k * STEP_S);
      if (!f) break;
      run.unshift(f);
    }
    return run.length >= 2 ? motion(run) : null;
  };
  const still: Flow = { w: 2, h: 2, u: new Float32Array(4), v: new Float32Array(4) };
  const flows = Array.from({ length: MOTIONS }, (_, m) => motionAt(time - (MOTIONS - 1 - m) * MOTION_EVERY * STEP_S));
  const flowNow = flows[MOTIONS - 1];
  if (!flowNow) throw new Error("falta la imatge d'abans de l'última: no es pot mesurar el moviment");

  // ── El passat i el futur, tot seguit ──────────────────────────────────────
  const missing: number[] = [];
  const past: Field[] = [];
  for (let k = 0; k <= PAST_STEPS; k++) {
    const t = time - (PAST_STEPS - k) * STEP_S;
    const f = fields.get(t);
    if (!f) missing.push(t);
    past.push(f ?? past[past.length - 1] ?? { w: CALC.w, h: CALC.h, d: new Float32Array(N) });
  }
  const frames = [...past, ...extrapolate(fields.get(time)!, flowNow, FUTURE_STEPS)];
  if (frames.length !== ATLAS_FRAMES) throw new Error(`l'atles hauria de tenir ${ATLAS_FRAMES} imatges i en té ${frames.length}`);

  // ── El que es diu de cada punt ────────────────────────────────────────────
  const solid = solidRain(frames[PAST_STEPS]);
  const points: OperaPoints['points'] = {};
  for (const p of POINTS) {
    // El píxel fa un quilòmetre, i una mica més o menys segons la latitud.
    const series = seriesOf(frames.slice(PAST_STEPS), p.x, p.y);
    const near = nearestRain(solid, CALC.w, CALC.h, p.x, p.y, KM_PX);
    if (series || near) points[p.id] = [series, near?.km ?? null, near?.deg ?? null];
  }

  const atlas = await atlasOf(frames);
  save(`${OPERA_DIR}/a/${time}.webp`, atlas);
  save(`${OPERA_DIR}/m/${time}.png`, await motionImage(flows.map((f) => f ?? flowNow ?? still)));
  save(`${OPERA_DIR}/i/${time}.png`, await stillImage(fields.get(time)!));

  // ── Puntuar la de fa dues hores ───────────────────────────────────────────
  const base = time - FUTURE_STEPS * STEP_S;
  const scores: OperaScores = (await pullSnapshot<OperaScores>(OPERA_SCORES))?.data
    ?? { since: new Date(time * 1000).toISOString(), lastBase: 0, days: {} };
  const baseField = fields.get(base);
  const rainAt = (t: number) => {
    const f = fields.get(t);
    return f ? crop(f, SCORE_GRID).d.reduce((s, v) => s + (v >= 15 ? 1 : 0), 0) : 0;
  };
  if (base > scores.lastBase && baseField && flows[0] && Math.max(rainAt(base), rainAt(time)) >= MIN_RAIN_PX) {
    const predicted = extrapolate(baseField, flows[0], FUTURE_STEPS);
    const day = new Date(base * 1000).toISOString().slice(0, 10);
    const d = scores.days[day] ??= { bases: 0, nowcast: {}, still: {} };
    const add = (tally: Tally, key: string, c: [number, number, number]) => {
      const was = tally[key] ?? [0, 0, 0];
      tally[key] = [was[0] + c[0], was[1] + c[1], was[2] + c[2]];
    };
    const stillCrop = crop(baseField, SCORE_GRID);
    for (const lead of LEADS) {
      const obs = fields.get(base + lead * STEP_S);
      if (!obs) continue;
      const o = crop(obs, SCORE_GRID);
      const p = crop(predicted[lead - 1], SCORE_GRID);
      for (const th of THRESHOLDS) {
        const key = `${th}/${(lead * STEP_S) / 60}`;
        add(d.nowcast, key, contingency(p, o, th, TOLERANCE));
        add(d.still, key, contingency(stillCrop, o, th, TOLERANCE));
      }
    }
    /*
     * I les frases de les fitxes, punt per punt: les que s'haurien dit fa dues
     * hores i si ha plogut. Un punt on ja plovia no compta: no s'hi anuncia res.
     */
    const seen = Array.from({ length: FUTURE_STEPS + 1 }, (_, k) => fields.get(base + k * STEP_S) ?? null);
    if (seen.every((f) => f)) {
      const said = [baseField, ...predicted];
      const phrases = d.phrases ??= {};
      const caught = d.caught ??= [0, 0];
      for (const p of POINTS) {
        const wet = (k: number) => shareAt(seen[k]!, p.x, p.y, 2).share >= 0.4;
        if (wet(0)) continue;
        let first = 1;
        while (first <= FUTURE_STEPS && !wet(first)) first++;
        const rained = first <= FUTURE_STEPS;
        const series = seriesOf(said, p.x, p.y);
        const v = series ? verdictOf(series) : null;
        if (rained) { caught[0]++; if (v) caught[1]++; }
        if (!v || v.kind === 'now') continue;
        const key = `${v.kind}/${v.start <= 6 ? 30 : v.start <= 12 ? 60 : 120}`;
        add(phrases, key, [1, rained ? 1 : 0, rained && Math.abs(first - v.start) <= 3 ? 1 : 0]);
      }
    }
    d.bases++;
    scores.lastBase = base;
    writeSnapshot(OPERA_SCORES, SOURCE, scores, new Date(base * 1000).toISOString());
  }

  // ── Publicar ──────────────────────────────────────────────────────────────
  const iso = new Date(time * 1000).toISOString();
  const index: OperaIndex = { time, missing };
  writeSnapshot(OPERA_POINTS, SOURCE, { time, points } satisfies OperaPoints, iso);
  writeSnapshot(OPERA_INDEX, SOURCE, index, iso);
  const dead = history.published.filter((t) => t < time - ALIVE_S);
  history.published = [...history.published.filter((t) => t >= time - ALIVE_S && t !== time), time];
  save(HISTORY, packHistory(history));
  recordFreshness({
    source: FRESHNESS,
    lastSuccessAt: new Date().toISOString(),
    lastDataTs: iso,
    stalenessLimitMin: STALE_MIN,
    rows: raw.size,
    apiCalls: calls,
  });

  console.log(
    `Radar de les ${iso.slice(11, 16)} UTC, ${Math.round((Date.now() / 1000 - time) / 60)} min enrere · `
    + `${raw.size} imatges noves, ${missing.length} que falten · ${removed} ecos fixos trets · `
    + `${rainAt(time)} km² de pluja al país · atles de ${Math.round(atlas.length / 1024)} kB · `
    + `${((Date.now() - started) / 1000).toFixed(1)} s`,
  );

  const pub = await publish();
  const cfg = s3Config();
  if (!pub.skipped && cfg) {
    console.log(`Publicat: ${pub.uploaded} fitxers · ${(pub.bytes / 1048576).toFixed(1)} MB`);
    await publishWidget(cfg).catch((err) => console.warn(`El widget del radar no s'ha pogut pujar: ${String(err).slice(0, 200)}`));
    // El que ja no es pot estar mirant. Si no es pot esborrar no passa res: són uns quilobytes.
    for (const t of dead) {
      for (const key of [`a/${t}.webp`, `m/${t}.png`, `i/${t}.png`]) {
        await s3Fetch(cfg, { method: 'DELETE', key: `${OPERA_DIR}/${key}` }).catch(() => null);
      }
    }
  }
}

main().catch((err) => reportFailure({
  source: FRESHNESS, lastSuccessAt: '', lastDataTs: null, stalenessLimitMin: STALE_MIN, rows: 0, apiCalls: 0,
}, err));
