/**
 * Worker · agua: embalses, aforos de río y estado de sequía.
 *
 * Tres datasets de la Agència Catalana de l'Aigua en el portal de datos
 * abiertos. Todos cubren **solo las conques internes**: el Segre y el Ebro son
 * de la Confederación Hidrográfica del Ebro y no están aquí. Eso hay que decirlo
 * en la página, porque un mapa de embalses de Catalunya sin Riba-roja ni Rialb
 * parece incompleto — y lo es, pero no por nuestra culpa.
 *
 * ## Lo que se descubrió mirando los datos antes de escribir nada
 *
 * **El registro de sequía no es un dato en vivo.** `i5n8-43cw` guarda *cambios de
 * estado*, no lecturas: 8.677 filas para 630 municipios, y la más reciente es del
 * 16 de mayo de 2025. El estado actual de 628 de esos 630 municipios es
 * NORMALITAT.
 *
 * Eso no significa que el fichero esté roto — significa que la sequía se acabó y
 * desde entonces no ha habido decretos. Pero **no se puede distinguir** «no ha
 * cambiado» de «han dejado de publicarlo», así que el estado nunca se muestra sin
 * la fecha del último cambio al lado. Publicar «normalitat» a secas durante una
 * sequía nueva sería el peor fallo posible de esta fuente.
 *
 * **Los embalses y los aforos sí son de hoy**, actualizados a las 06:11 y 06:22.
 * Y los embalses traen el porcentaje de volumen, que es la cifra que la gente
 * busca de verdad.
 *
 * ## Consultas
 *
 * Las de embalses y ríos van **filtradas por día**, no agregadas sobre toda la
 * serie: son datasets de 12 y 45 millones de filas y un `$group` sin filtro de
 * fecha tarda minutos. Es la misma lección que ya costó tiempo con la XEMA.
 *
 * Salida: data/cache/water.json
 */
import { soql } from '../lib/socrata.ts';
import { utm31ToLatLon } from '../lib/geo.ts';
import {
  DAILY_LIMITS, QuotaGuard, publish, recordFreshness, reportFailure, syncState, writeSnapshot,
} from '../lib/store.ts';

const RESERVOIRS = 'vjx7-6kcp';
const RIVERS = '3yr3-vq6y';
const DROUGHT = 'i5n8-43cw';
/** La sèrie diària dels embassaments, des del 2000: un valor per dia i embassament. */
const RESERVOIR_DAILY = 'gn9e-3qhr';

/** Com està un embassament comparat amb el mateix dia de tots els anys. */
export interface SameDay {
  /** El dia del calendari que es compara, `MM-DD`. */
  md: string;
  since: number;
  /** Anys passats amb dada aquell dia. */
  years: number;
  /** En quants d'aquests anys n'hi havia menys que ara. */
  lower: number;
  driest: { year: number; pct: number };
  fullest: { year: number; pct: number };
}

interface Row { [k: string]: string }

export interface Reservoir {
  code: string;
  name: string;
  basin: string;
  lat: number;
  lon: number;
  /** Porcentaje de volumen embalsado. Es la cifra que la gente busca. */
  pct: number | null;
  volumeHm3: number | null;
  levelM: number | null;
  /** El mismo porcentaje hace 30 días, para poder decir si sube o baja. */
  pct30d: number | null;
  /** El mateix dia dels anys passats. Opcional: els fitxers d'abans del 3 de desembre de 2026 no en porten. */
  sameDay?: SameDay | null;
  at: string;
}

export interface RiverGauge {
  code: string;
  name: string;
  basin: string;
  subbasin: string;
  lat: number;
  lon: number;
  /** Caudal en m³/s. */
  flow: number | null;
  levelM: number | null;
  at: string;
}

export interface DroughtEntry {
  /** Unidad de explotación: la sequía se declara por acuífero, no por municipio. */
  unit: string;
  /** Estado hidrológico: NORMALITAT, PREALERTA, ALERTA, EXCEPCIONALITAT, EMERGÈNCIA… */
  hydro: string;
  /** Estado pluviométrico, que va por su cuenta. */
  rain: string;
  /** Fecha del último cambio. **Nunca se muestra el estado sin ella.** */
  since: string;
}

export interface WaterData {
  reservoirs: Reservoir[];
  rivers: RiverGauge[];
  drought: {
    /** INE de 5 dígitos → estado. */
    byMunicipality: Record<string, DroughtEntry>;
    /** Fecha del cambio más reciente de todo el registro. */
    lastChange: string | null;
    /** Cuántos municipios hay en cada estado, para el resumen. */
    counts: Record<string, number>;
  };
  /**
   * Tots els embassaments junts —les conques internes que gestiona l'ACA—, en
   * volum i no en mitjana de percentatges: Susqueda pesa cent vegades Foix.
   */
  total?: { pct: number; volumeHm3: number; capacityHm3: number; sameDay: SameDay | null } | null;
}

const num = (v: string | undefined) => (v == null || v === '' ? null : Number(v));
const r1 = (v: number | null) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
const r2 = (v: number | null) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * La lectura más reciente de cada estación y variable.
 *
 * El dataset trae una fila por estación, variable y media hora, así que hay que
 * quedarse con la última de cada par. Se ordena por día y hora **en el servidor**
 * para que el recorte por `$limit` no deje fuera justo lo más nuevo.
 */
function latestByStation(rows: Row[], variable: string): Map<string, Row> {
  const out = new Map<string, Row>();
  for (const r of rows) {
    if (r.tipus_variable !== variable) continue;
    const prev = out.get(r.codi_estacio);
    const key = `${r.dia}${r.hora}`;
    if (!prev || key > `${prev.dia}${prev.hora}`) out.set(r.codi_estacio, r);
  }
  return out;
}

function stamp(r: Row | undefined): string {
  return r ? `${r.dia.slice(0, 10)}T${(r.hora ?? '00:00').slice(0, 5)}` : '';
}

async function main() {
  // El comptador de quota i el registre de frescor viuen al magatzem:
  // sense això, cada execució automàtica començaria de zero i en
  // publicaria un amb una sola entrada. Abans de construir el guardià.
  await syncState('water');
  const quota = new QuotaGuard(DAILY_LIMITS);
  const started = Date.now();
  let calls = 0;

  // ── Embalses ──────────────────────────────────────────────────────────────
  const resRows = await soql<Row>(RESERVOIRS, {
    select: 'codi_estacio,estacio,conca,utm_x,utm_y,dia,hora,tipus_variable,valor',
    where: `dia >= '${day(-2)}'`,
    order: 'dia DESC, hora DESC',
    limit: 20_000,
  });
  calls++;

  const pct = latestByStation(resRows, 'Percentatge volum embassat');
  const vol = latestByStation(resRows, 'Volum embassat');
  const lvl = latestByStation(resRows, 'Nivell absolut');

  // Comparación con hace un mes: un porcentaje suelto no dice si sube o baja, y
  // en un embalse la tendencia importa más que el nivel.
  const monthAgo = await soql<Row>(RESERVOIRS, {
    select: 'codi_estacio,valor,dia,hora',
    where: `dia = '${day(-30)}' AND tipus_variable = 'Percentatge volum embassat'`,
    order: 'hora DESC',
    limit: 5_000,
  });
  calls++;
  const pctThen = new Map<string, number>();
  for (const r of monthAgo) {
    if (!pctThen.has(r.codi_estacio)) {
      const v = num(r.valor);
      if (v != null) pctThen.set(r.codi_estacio, v);
    }
  }

  let total: WaterData['total'] = null;
  const reservoirs: Reservoir[] = [...pct.keys()].map((code) => {
    const p = pct.get(code)!;
    const { lat, lon } = utm31ToLatLon(Number(p.utm_x), Number(p.utm_y));
    return {
      code,
      name: p.estacio,
      basin: p.conca ?? '',
      lat: r2(lat)!,
      lon: r2(lon)!,
      pct: r1(num(p.valor)),
      volumeHm3: r1(num(vol.get(code)?.valor)),
      levelM: r1(num(lvl.get(code)?.valor)),
      pct30d: r1(pctThen.get(code) ?? null),
      at: stamp(p),
    };
  }).sort((a, b) => (b.volumeHm3 ?? 0) - (a.volumeHm3 ?? 0));

  /*
   * ── El mateix dia, els altres anys ───────────────────────────────────────
   *
   * Un 63 % no diu si és molt o poc: a Darnius, un desembre normal és un 70 i
   * el del 2023 va ser un 20. Es demana la sèrie diària del mateix dia del
   * calendari de cada any des del 2000 —una fila per embassament i any, unes
   * dues-centes— i es compta en quants n'hi havia menys.
   *
   * El dia exacte i no una finestra: un embassament no canvia de nivell d'un
   * dia per l'altre com una temperatura, i amb un valor per any la frase és
   * «més ple que en 20 dels 26 anys», que s'entén sense percentils.
   */
  const refDay = reservoirs.map((r) => r.at.slice(0, 10)).sort().at(-1);
  if (refDay) {
    const md = refDay.slice(5, 10) === '02-29' ? '02-28' : refDay.slice(5, 10);
    const thisYear = Number(refDay.slice(0, 4));
    const dates = Array.from({ length: thisYear - 2000 }, (_, i) => `'${2000 + i}-${md}T00:00:00.000'`);
    const past = await soql<Row>(RESERVOIR_DAILY, {
      select: 'dia,estaci,percentatge_volum_embassat,volum_embassat',
      where: `dia in(${dates.join(',')})`,
      limit: 5_000,
    });
    calls++;
    const sameDayOf = (now: number, rows: Array<{ year: number; pct: number }>): SameDay | null => {
      if (rows.length < 10) return null;
      const sorted = [...rows].sort((a, b) => a.pct - b.pct);
      return {
        md,
        since: Math.min(...rows.map((r) => r.year)),
        years: rows.length,
        lower: rows.filter((r) => r.pct < now).length,
        driest: sorted[0],
        fullest: sorted[sorted.length - 1],
      };
    };
    /*
     * Els noms de les dues sèries són els mateixos, menys el de Sant Ponç, que
     * a la del dia a dia de vegades porta davant el codi de la central
     * («Central - CHS2289 Embassament de Sant Ponç…»). Sense treure'l, Sant Ponç
     * no trobaria cap any, i el total cap any complet.
     */
    const bare = (n: string) => n.replace(/^Central - \S+ /, '');
    for (const x of past) x.estaci = bare(x.estaci);
    for (const r of reservoirs) {
      if (r.pct == null) continue;
      const rows = past
        .filter((x) => x.estaci === bare(r.name) && num(x.percentatge_volum_embassat) != null)
        .map((x) => ({ year: Number(x.dia.slice(0, 4)), pct: num(x.percentatge_volum_embassat)! }));
      r.sameDay = sameDayOf(r.pct, rows);
    }

    /*
     * I el total, en volum. Un any entra només si porta **tots** els
     * embassaments d'ara: sense Susqueda, qualsevol any semblaria sec.
     */
    const counted = reservoirs.filter((r) => r.pct != null && r.pct > 0 && r.volumeHm3 != null);
    const capacity = (vol: number, pct: number) => (vol * 100) / pct;
    if (counted.length) {
      const capNow = counted.reduce((a, r) => a + capacity(r.volumeHm3!, r.pct!), 0);
      const volNow = counted.reduce((a, r) => a + r.volumeHm3!, 0);
      const caps = new Map(counted.map((r) => [bare(r.name), capacity(r.volumeHm3!, r.pct!)]));
      const byYear = new Map<number, Map<string, number>>();
      for (const x of past) {
        const v = num(x.volum_embassat);
        if (v == null || !caps.has(x.estaci)) continue;
        const y = Number(x.dia.slice(0, 4));
        byYear.set(y, (byYear.get(y) ?? new Map()).set(x.estaci, v));
      }
      const years = [...byYear]
        .filter(([, m]) => m.size === caps.size)
        .map(([year, m]) => ({ year, pct: r1(([...m.values()].reduce((a, v) => a + v, 0) / capNow) * 100)! }));
      const pctNow = r1((volNow / capNow) * 100)!;
      total = { pct: pctNow, volumeHm3: r1(volNow)!, capacityHm3: r1(capNow)!, sameDay: sameDayOf(pctNow, years) };
    }
  }

  // ── Aforos de río ─────────────────────────────────────────────────────────
  const riverRows = await soql<Row>(RIVERS, {
    select: 'codi_estacio,estacio,conca,subconca,utm_x,utm_y,dia,hora,tipus_variable,valor',
    where: `dia >= '${day(-1)}'`,
    order: 'dia DESC, hora DESC',
    limit: 30_000,
  });
  calls++;

  const flow = latestByStation(riverRows, 'Cabal riu');
  const level = latestByStation(riverRows, 'Nivell riu');

  const rivers: RiverGauge[] = [...new Set([...flow.keys(), ...level.keys()])].map((code) => {
    const r = flow.get(code) ?? level.get(code)!;
    const { lat, lon } = utm31ToLatLon(Number(r.utm_x), Number(r.utm_y));
    return {
      code,
      name: r.estacio,
      basin: r.conca ?? '',
      subbasin: r.subconca ?? '',
      lat: r2(lat)!,
      lon: r2(lon)!,
      flow: r2(num(flow.get(code)?.valor)),
      levelM: r2(num(level.get(code)?.valor)),
      at: stamp(flow.get(code) ?? level.get(code)),
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'ca'));

  // ── Sequía ────────────────────────────────────────────────────────────────
  // El registro entero cabe en una consulta: son 8.677 filas.
  const droughtRows = await soql<Row>(DROUGHT, {
    select: 'data_canvi_estat_sequera,codi_municipi,municipi,unitat_explotaci,'
      + 'estat_sequera_hidrol_gic,estat_sequera_pluviom_tric',
    limit: 20_000,
  });
  calls++;

  const byMunicipality: Record<string, DroughtEntry> = {};
  let lastChange: string | null = null;
  for (const r of droughtRows) {
    // El código del dataset lleva seis dígitos —el INE de cinco más el de
    // control— y nuestras ubicaciones guardan cinco. Sin recortar, no cruza nada.
    const ine5 = (r.codi_municipi ?? '').slice(0, 5);
    if (!ine5) continue;
    const since = (r.data_canvi_estat_sequera ?? '').slice(0, 10);
    const prev = byMunicipality[ine5];
    if (!prev || since > prev.since) {
      byMunicipality[ine5] = {
        unit: r.unitat_explotaci ?? '',
        hydro: r.estat_sequera_hidrol_gic ?? '',
        rain: r.estat_sequera_pluviom_tric ?? '',
        since,
      };
    }
    if (!lastChange || since > lastChange) lastChange = since;
  }

  const counts: Record<string, number> = {};
  for (const e of Object.values(byMunicipality)) {
    counts[e.hydro] = (counts[e.hydro] ?? 0) + 1;
  }

  quota.spend('socrata', calls);

  // ── Informe ───────────────────────────────────────────────────────────────
  //
  // Comprobar que la conversión de UTM cae dentro de Catalunya es la única forma
  // barata de saber que la fórmula es correcta: un error de huso o de elipsoide
  // no da excepción, mueve los puntos unos kilómetros y solo se ve en un mapa.
  const inBox = (p: { lat: number; lon: number }) =>
    p.lat > 40.4 && p.lat < 43.0 && p.lon > 0.0 && p.lon < 3.4;
  const strays = [...reservoirs, ...rivers].filter((p) => !inBox(p));

  console.log(`Embassaments: ${reservoirs.length}`);
  for (const r of reservoirs) {
    const trend = r.pct != null && r.pct30d != null
      ? ` (${r.pct - r.pct30d >= 0 ? '+' : ''}${(r.pct - r.pct30d).toFixed(1)} punts en 30 dies)`
      : '';
    console.log(`  ${r.name.slice(0, 40).padEnd(42)} ${String(r.pct ?? '—').padStart(5)} %`
      + ` · ${String(r.volumeHm3 ?? '—').padStart(7)} hm³${trend}`);
  }

  console.log(`\nAforaments de riu: ${rivers.length}`);
  const withFlow = rivers.filter((r) => r.flow != null);
  const top = [...withFlow].sort((a, b) => (b.flow ?? 0) - (a.flow ?? 0)).slice(0, 3);
  console.log(`  amb cabal: ${withFlow.length}`);
  for (const r of top) console.log(`  més cabal: ${r.flow} m³/s  ${r.name}`);

  console.log(`\nSequera: ${Object.keys(byMunicipality).length} municipis al registre`);
  for (const [state, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${state.padEnd(20)} ${n}`);
  }
  console.log(`  últim canvi registrat: ${lastChange}`);
  if (lastChange && Date.now() - Date.parse(lastChange) > 400 * 86_400_000) {
    console.warn('  avís: fa més d\'un any del darrer canvi. El registre només anota canvis,');
    console.warn('  però no es pot distingir «no ha canviat» de «han deixat de publicar-ho».');
  }

  if (strays.length) {
    console.warn(`\navís: ${strays.length} estacions cauen fora de Catalunya després de convertir`);
    for (const s of strays.slice(0, 5)) console.warn(`  ${s.name}: ${s.lat}, ${s.lon}`);
  } else {
    console.log('\nConversió UTM 31N: totes les estacions cauen dins de Catalunya.');
  }

  const data: WaterData = {
    reservoirs,
    rivers,
    drought: { byMunicipality, lastChange, counts },
    total,
  };

  const newest = reservoirs[0]?.at ?? null;
  writeSnapshot('water', 'Agència Catalana de l’Aigua · dades obertes', data, newest);
  recordFreshness({
    source: 'water',
    lastSuccessAt: new Date().toISOString(),
    lastDataTs: newest,
    /*
     * La lectura es la de las 03:30 de cada día, pero el portal no la publica
     * hasta las 07:10 UTC —medido en noviembre de 2026 con `:created_at`—, así
     * que lo «de madrugada» que decía aquí era la hora del dato y no la de
     * publicarlo. Con el worker a las 06:00 UTC se bajaba siempre la de ayer y
     * `/estat` se ponía rojo cada mañana. Ahora `diari.yml` se dispara a las
     * 08:00 UTC y lo normal es llegar a unas 31 h antes del refresco siguiente;
     * 36 deja margen para que la fuente o GitHub lleguen un poco tarde.
     */
    stalenessLimitMin: 60 * 36,
    rows: reservoirs.length + rivers.length + Object.keys(byMunicipality).length,
    apiCalls: calls,
  });

  console.log(`\n→ data/cache/water.json (${((Date.now() - started) / 1000).toFixed(1)} s, ${calls} consultes)`);

  const pub = await publish();
  if (!pub.skipped) {
    console.log(`Publicat a l'emmagatzematge: ${pub.uploaded} fitxers · ${(pub.bytes / 1048576).toFixed(1)} MB`);
  }
}

main().catch((err) => reportFailure({
  source: 'water', lastSuccessAt: '', lastDataTs: null,
    stalenessLimitMin: 60 * 36, rows: 0, apiCalls: 0,
}, err));

