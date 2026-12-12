import 'server-only';
import { plainJson, snapshot } from './cache-store';
import {
  ALL_VARIABLES, LAPSE_RATE, VARIABLES, apparentTemperature,
  type VariableSlug,
} from './variables';
import { moonPhase, nextMoonEvents, sunTimes } from './astronomy';
import { airCellKey } from './air-grid';
import { aqiWithNo2, correctNo2, no2Correction, no2SubIndex, type No2Correction, type No2Donor } from './air-correction';
import type { DaySpread, MonthProgress, RainProgress } from './climate-math';
import { windShard, type WindIndex } from './wind';
import {
  aggregateDaily, mergeHourly, type PointForecast, type StoredDaily,
} from './forecast-merge';
import {
  FRESHNESS_SOURCES, airShard, forecastShard, freshnessShard, historyShard,
} from './shards';
import {
  AIR_VARIABLES, POLLENS, POLLUTANTS, SUB_INDEX_OF, SUB_INDICES,
  airShort, pollenLevel, type AirSlug, type PollenLevel,
} from './air-variables';
import type {
  CurrentConditions, DailyPoint, HourlyPoint, LocationForecast,
} from './forecast-types';
import { instantOf } from './format';
import type { TileGrid } from './mercator';
import type { Location } from './territory';
import type { Lang } from './lang';
import { LEVEL_RANK, type Warning } from './warning-stack';
import type { RainWarning } from './narrative';
import type { MeasuredRain } from './recent-rain';
import { WARNING_ZONES_SHARD, type WarningZones } from './warning-zones';
import { DAILY_BIAS_SHARD, biasCorrectionAt, correctSeries, type DailyBias } from './daily-bias';
import { NOWCAST_PUBLIC, OPERA_INDEX, OPERA_MAX_AGE_MIN, STEP_S, type OperaIndex } from './radar-grid';
import { OPERA_POINTS, verdictOf, type OperaPoints, type SoonVerdict } from './rain-soon';
import { RADAR_NOW_MAX_AGE_MIN, RADAR_NOW_SHARD, operaVerdict, radarVerdict, type RadarNow } from './radar-now';
import { isWet } from './weather-codes';
import {
  MODEL_ONLY_WEIGHT, NOW_MAX_AGE_MIN, NOW_SHARD, fadeNow, type NowTemperature,
} from './now-temperature';
import { COMPARE_SHARD, type CompareScores } from './temperature-compare';
import { rivalsShard, type RivalsWindow } from './verify';

/**
 * Observación y predicción para una ubicación.
 *
 * Lee únicamente lo que han dejado los workers en `data/cache/`. Ninguna
 * petición de un usuario dispara jamás una llamada a una API externa: es el
 * principio rector de la arquitectura, y es lo que mantiene la cuota bajo
 * control y la latencia predecible.
 */

/*
 * De dónde salen los datos: `cache-store.ts`.
 *
 * Antes esto era un `readFileSync` con memorización por `mtime`. Sigue
 * siéndolo cuando se trabaja en local — la capa de abajo lo resuelve— pero en
 * producción no hay disco, así que **leer pasó a ser asíncrono** y con él todos
 * los lectores de este fichero.
 *
 * El plazo de cada fuente, el tope de trozos de predicción en memoria y qué
 * hacer si el almacén falla están allí, no aquí.
 */

/**
 * La hora en curso, en hora local de Madrid y con el formato de las series
 * (2026-08-31T14).
 *
 * Estaba duplicada en LocationView con un comentario largo explicando por qué el
 * replace no es cosmético. Al aparecer el tercer sitio que la necesitaba —aire,
 * radar, comparativa— tocaba darle un solo hogar: es la clase de detalle que, si
 * se copia, se arregla en un sitio y se queda roto en los otros dos.
 *
 * toLocaleString('sv-SE') devuelve 2026-08-31 14:30 con **espacio**, y las
 * series de Open-Meteo usan T. Sin unificarlos, la búsqueda de la hora actual no
 * encuentra nada y cae al primer elemento — las 00:00, con UV cero y cielo
 * despejado. No da error: da datos plausibles y falsos.
 */
export function localNowHour(): string {
  return new Date()
    .toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' })
    .replace(' ', 'T')
    .slice(0, 13);
}

/**
 * L'hora local d'ara, decimal i amb els minuts: les 19.55 són 19,92.
 *
 * Per al cel del titular, que es calcula amb l'altura del sol: quinze graus
 * per hora, així que l'hora en punt no n'hi ha prou a prop de la posta.
 */
export function localClockHour(): number {
  const hm = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(11, 16);
  const [h, m] = hm.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h + m / 60 : 12;
}

/** El día de hoy en hora local de Madrid, 2026-08-31. */
export function localToday(): string {
  return localNowHour().slice(0, 10);
}

/** Índice de la hora en curso dentro de una serie horaria. Cero si no la alcanza. */
function nowIndex(times: string[]): number {
  const now = localNowHour();
  const i = times.findIndex((t) => t.slice(0, 13) === now);
  return i >= 0 ? i : 0;
}

// ── Observación ─────────────────────────────────────────────────────────────

export interface RawObservation {
  station: string;
  ts: string;
  ageMin: number;
  values: Partial<Record<VariableSlug, { value: number; ts: string; provisional: boolean }>>;
  precip24h?: number;
  /**
   * Extremos del día natural en curso, desde la medianoche de Madrid.
   *
   * No es lo mismo que las últimas 24 h, y la diferencia importa: a las nueve de
   * la mañana, «el poble més càlid d'avui» no puede incluir la máxima de ayer a
   * las cinco de la tarde, que es lo que devolvería una ventana móvil.
   */
  today?: { tMax: number | null; tMin: number | null; precip: number | null };
  /** Lo mismo para el día natural anterior. Ver el worker: el dataset diario llega dos días tarde. */
  yesterday?: { tMax: number | null; tMin: number | null; precip: number | null };
}

/**
 * Observación cruda de todas las estaciones.
 *
 * La usan los ránquings, que preguntan por estación y no por ubicación. Se
 * expone el snapshot entero en vez de duplicar el lector: la ventana de un
 * segundo del  statSync  y la memorización por  mtime  valen igual aquí, y tener
 * dos copias de esa lógica es tener una que se queda sin arreglar.
 */
export async function allObservations(): Promise<{ data: RawObservation[]; source: string } | null> {
  const snap = await snapshot<RawObservation[]>('xema-current');
  return snap ? { data: snap.data, source: snap.source } : null;
}


/*
 * Los tipos de la observación y de la predicción viven en forecast-types.ts y se
 * reexportan desde aquí: quien consume esta capa sigue importando de un solo
 * sitio, y narrative.ts puede cargarlos sin arrastrar node:fs.
 */
export type { CurrentConditions, DailyPoint, HourlyPoint, LocationForecast };

/*
 * El gradient tèrmic estàndard viu a `variables.ts`.
 *
 * També el necessita el worker que comprova l'encert dels models —per baixar
 * la predicció des de la cota que el model creu que té el terreny fins a la de
 * l'estació que la comprovarà— i ha de ser exactament el mateix número.
 */

/**
 * La temperatura d'ara d'un lloc, de la xifra que el worker d'observació
 * calcula per a cada punt de predicció. El punt té la seva cota i el lloc la
 * seva: entre totes dues hi ha, al 90 % dels llocs, menys de vint metres.
 */
async function estimateFor(loc: Location): Promise<{ t: number; at: string; ageMin: number; modelOnly: boolean } | null> {
  if (!loc.forecastPointId) return null;
  const snap = await snapshot<NowTemperature>(NOW_SHARD);
  const p = snap?.data.points[loc.forecastPointId];
  if (!snap || !p) return null;
  const ageMin = Math.round((Date.now() - Date.parse(snap.data.at)) / 60_000);
  if (ageMin > NOW_MAX_AGE_MIN) return null;
  const t = loc.altitud != null ? p.t - (loc.altitud - p.e) * LAPSE_RATE : p.t;
  return { t: Math.round(t * 10) / 10, at: snap.data.at, ageMin, modelOnly: p.w < MODEL_ONLY_WEIGHT };
}

export async function currentFor(loc: Location): Promise<CurrentConditions | null> {
  const [snap, estimate] = await Promise.all([snapshot<RawObservation[]>('xema-current'), estimateFor(loc)]);
  if (!snap || !loc.stationRef) return null;
  const obs = snap.data.find((o) => o.station === loc.stationRef!.codi);
  if (!obs) return null;

  const t = obs.values.temperature?.value ?? null;
  const wind = obs.values.wind_speed?.value ?? null;
  const hum = obs.values.humidity?.value ?? null;

  // Sense la xifra corregida, la lectura de l'estació amb el gradient estàndar:
  // el mètode d'abans, que mesurat amb el retard de la XEMA fa 1,38 °C d'error
  // contra 0,85–0,95 de l'altre. Només és el recurs per quan l'altre falta.
  const dAlt = loc.stationRef.dAltM;
  const fromStation = t != null && dAlt != null ? t - dAlt * LAPSE_RATE : t;
  const adjusted = estimate?.t ?? fromStation;

  return {
    station: loc.stationRef,
    observedAt: obs.ts,
    ageMin: Math.round((Date.now() - Date.parse(obs.ts)) / 60_000),
    provisional: Object.values(obs.values).some((v) => v?.provisional),
    temperature: t,
    temperatureAdjusted: adjusted != null ? Math.round(adjusted * 10) / 10 : null,
    estimate: estimate ? { at: estimate.at, ageMin: estimate.ageMin, modelOnly: estimate.modelOnly } : null,
    apparent: adjusted != null && wind != null && hum != null
      ? Math.round(apparentTemperature(adjusted, wind, hum) * 10) / 10
      : null,
    humidity: hum,
    windSpeed: wind,
    windDirection: obs.values.wind_direction?.value ?? null,
    windGust: obs.values.wind_gust?.value ?? null,
    pressure: obs.values.pressure?.value ?? null,
    precip24h: obs.precip24h ?? null,
    todayMax: adjust(obs.today?.tMax ?? null, dAlt),
    todayMin: adjust(obs.today?.tMin ?? null, dAlt),
    todayPrecip: obs.today?.precip ?? null,
    yesterdayMax: adjust(obs.yesterday?.tMax ?? null, dAlt),
    yesterdayMin: adjust(obs.yesterday?.tMin ?? null, dAlt),
    yesterdayPrecip: obs.yesterday?.precip ?? null,
    stationExtremes: {
      todayMax: obs.today?.tMax ?? null,
      todayMin: obs.today?.tMin ?? null,
      yesterdayMax: obs.yesterday?.tMax ?? null,
      yesterdayMin: obs.yesterday?.tMin ?? null,
    },
    // El worker calcula la mitjanit en començar i escriu la instantània uns
    // segons després: la data d'escriptura és la del dia que ha agregat.
    aggregatesDay: madridDay(snap.fetchedAt),
    source: snap.source,
  };
}

/** Un instant ISO → el dia natural de Madrid, `AAAA-MM-DD`. */
function madridDay(iso: string): string {
  return new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 10);
}

/**
 * La pluja que la sèrie diària encara no té, d'una observació crua.
 *
 * Per a la fitxa de l'estació, que llegeix l'observació sense passar per
 * `currentFor()`. La fitxa d'un lloc la treu de `CurrentConditions`.
 */
export async function measuredRainOf(codi: string): Promise<MeasuredRain | null> {
  const snap = await snapshot<RawObservation[]>('xema-current');
  const obs = snap?.data.find((o) => o.station === codi);
  if (!snap || !obs) return null;
  return {
    day: madridDay(snap.fetchedAt),
    today: obs.today?.precip ?? null,
    yesterday: obs.yesterday?.precip ?? null,
  };
}

/** Aplica el gradiente estándar a una temperatura de estación. */
function adjust(value: number | null, dAltM: number | null): number | null {
  if (value == null) return null;
  const v = dAltM != null ? value - dAltM * LAPSE_RATE : value;
  return Math.round(v * 10) / 10;
}

// ── Predicción ──────────────────────────────────────────────────────────────

interface ForecastData {
  times: string[];
  points: Record<string, Record<string, PointForecast>>;
  /**
   * El resumen por días, ya fusionado entre modelos y sin orto ni ocaso.
   *
   * Opcional porque un fichero escrito antes de que existiera no lo trae, y
   * entonces se calcula al vuelo. Ver `src/lib/shards.ts`.
   */
  daily?: Record<string, StoredDaily>;
  models: string[];
}

/**
 * De las columnas guardadas a los días que espera la página.
 *
 * Dos cosas se ponen aquí y no en el worker, porque dependen del pueblo y no
 * del punto de rejilla: la corrección de altitud sobre las temperaturas, y el
 * orto y el ocaso.
 */
function fromStored(
  d: StoredDaily, tempCorrection: number, loc: Location, hourly: HourlyPoint[],
): DailyPoint[] {
  const corr = (v: number | null) => (v == null ? null : Math.round((v + tempCorrection) * 10) / 10);

  /*
   * Los días que la página tiene hora a hora, sacan su máxima de esas horas.
   *
   * No es purismo. La máxima guardada viene sin corregir por la altitud y se
   * corrige aquí; la de la tabla horaria viene corregida hora a hora. Son dos
   * redondeos distintos y en el 0,22 % de los casos daban un décimo de
   * diferencia —la tarjeta del día diciendo 20,2 y la tabla de debajo, 20,1—.
   * Un décimo no importa; que la ficha se contradiga a sí misma, sí.
   *
   * Solo para los días completos: el último de la ventana horaria está cortado
   * y su máxima sería la de media tarde, no la del día.
   */
  const byDay = new Map<string, HourlyPoint[]>();
  for (const h of hourly) {
    const day = h.time.slice(0, 10);
    const arr = byDay.get(day) ?? [];
    arr.push(h);
    byDay.set(day, arr);
  }
  const lastLoaded = [...byDay.keys()].at(-1);

  return d.date.map((date, i) => {
    const hs = date === lastLoaded ? undefined : byDay.get(date);
    const temps = hs?.map((h) => h.temperature).filter((v): v is number => v != null);
    const sun = loc.lat != null && loc.lon != null
      ? sunTimes(new Date(`${date}T12:00:00Z`), loc.lat, loc.lon)
      : null;
    return {
      date,
      tMax: temps?.length ? Math.max(...temps) : corr(d.tMax[i]),
      tMin: temps?.length ? Math.min(...temps) : corr(d.tMin[i]),
      weatherCode: d.weatherCode[i],
      precipitation: d.precipitation[i],
      precipProbability: d.precipProbability[i],
      precipHours: d.precipHours[i],
      snowfall: d.snowfall[i],
      windMax: d.windMax[i],
      gustMax: d.gustMax[i],
      windDirection: d.windDirection[i],
      uvMax: d.uvMax[i],
      snowLevel: d.snowLevel[i],
      sunrise: sun?.sunrise?.toISOString() ?? null,
      sunset: sun?.sunset?.toISOString() ?? null,
      spread: d.spread?.[i] ?? null,
    };
  });
}


export async function forecastFor(loc: Location, hours = 336, preview = false): Promise<LocationForecast | null> {
  if (!loc.forecastPointId || !loc.comarcaCodi) return null;
  // Solo el trozo de su comarca. El punto de un municipio de frontera está
  // duplicado en los dos trozos justamente para que aquí no haya que buscarlo.
  const [snap, radarNow, bias, opera, now] = await Promise.all([
    snapshot<ForecastData>(forecastShard(loc.comarcaCodi)),
    snapshot<RadarNow>(RADAR_NOW_SHARD),
    snapshot<DailyBias>(DAILY_BIAS_SHARD),
    NOWCAST_PUBLIC || preview ? snapshot<OperaPoints>(OPERA_POINTS).catch(() => null) : null,
    // Sense la temperatura d'ara, les hores es queden com les dona la predicció.
    estimateFor(loc).catch(() => null),
  ]);
  if (!snap) return null;
  const byModel = snap.data.points[loc.forecastPointId];
  if (!byModel) return null;

  const models = Object.keys(byModel);
  if (!models.length) return null;

  // Corrección de altitud: contra la orografía que asume el modelo, no contra
  // la cota oficial. Es la diferencia que el modelo "cree" que hay, y es la que
  // hay que compensar.
  const modelElev = byModel[models[0]].modelElevation;
  const dAlt = loc.altitud != null && modelElev != null ? loc.altitud - modelElev : 0;
  const tempCorrection = -dAlt * LAPSE_RATE;

  const times = snap.data.times.slice(0, hours);

  let hourly = mergeHourly(byModel, times, {
    tempCorrection, lat: loc.lat ?? null, lon: loc.lon ?? null,
  });

  /*
   * L'hora en curs, contrastada amb el radar: el model pot posar pluja a una
   * hora en què el radar de fa deu minuts no en veu cap, i al revés. Només
   * aquesta hora: les següents són predicció i ho continuen sent. El criteri
   * és a `radar-now.ts`.
   */
  let nowRadar: LocationForecast['nowRadar'] = null;
  const radarAge = radarNow ? (Date.now() - Date.parse(radarNow.data.at)) / 60_000 : Infinity;
  // Amb la previsió del radar a la vista, mana el mateix radar que la targeta.
  const o = opera?.data && Date.now() / 1000 - opera.data.time <= OPERA_MAX_AGE_MIN * 60 ? opera.data : null;
  if (o || (radarNow && radarAge <= RADAR_NOW_MAX_AGE_MIN)) {
    const nowIso = localNowHour();
    const i = hourly.findIndex((h) => h.time.slice(0, 13) === nowIso);
    const verdict = i < 0 ? null
      : o ? operaVerdict(hourly[i], o.points[loc.forecastPointId])
        : radarVerdict(hourly[i], radarNow!.data.points[loc.forecastPointId]);
    if (verdict) {
      hourly[i] = { ...hourly[i], weatherCode: verdict.weatherCode, precipitation: verdict.precipitation };
      // A l'hora de Madrid, que és com la llegeix la pàgina.
      const at = new Date(o ? o.time * 1000 : radarNow!.data.at).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', 'T');
      nowRadar = { by: verdict.by, at };
    }
  }

  /*
   * El resumen por días ya viene hecho del worker cuando el fichero lo trae.
   *
   * Sacarlo aquí obligaba a que el fichero cargara las 336 horas de cada punto
   * —la página enseña 48— y esas horas de más eran la mayor parte de los
   * 50 MB de la predicción. Ver `src/lib/shards.ts`.
   *
   * Se calcula igualmente si no viene: es lo que pasa con un fichero escrito
   * antes de este cambio, y con el disco local mientras no se refresca.
   */
  const stored = snap.data.daily?.[loc.forecastPointId];
  /*
   * Sense els dies que ja han passat. La sèrie comença les zero hores del dia
   * en què es va demanar, així que entre la mitjanit i el refresc següent el
   * primer dia és ahir, i la llista de catorze dies obria amb un dia que ja
   * s'ha acabat, amb la predicció que se'n feia i no el que va passar.
   */
  const today = localToday();
  let daily: DailyPoint[] = (stored
    ? fromStored(stored, tempCorrection, loc, hourly)
    : aggregateDaily(hourly, { lat: loc.lat ?? null, lon: loc.lon ?? null })
  ).filter((d) => d.date >= today);

  /*
   * La màxima i la mínima, i les hores amb elles, corregides amb l'error que
   * el model està fent a les estacions del voltant: els models aplanen el dia
   * i, sense això, la màxima sortia 1,1 °C baixa i la mínima 1,3 alta. El
   * mètode i les xifres són a `daily-bias.ts`. Sense estacions a l'abast, o
   * sense el fitxer, la predicció es queda com la dona el model.
   */
  // Un error d'estacions de fa més d'una setmana ja no és el d'ara: si el
  // worker s'atura, la predicció torna a ser la del model sense dir res fals.
  const biasFresh = bias != null && bias.data.to >= addDaysIso(today, -9);
  const biasCorrection = biasFresh && loc.lat != null && loc.lon != null
    ? biasCorrectionAt(loc.lat, loc.lon, loc.altitud ?? null, bias.data)
    : null;
  const rawTemps = hourly.map((h) => h.temperature);
  if (biasCorrection) {
    ({ hourly, daily } = correctSeries(hourly, daily, biasCorrection, today));
  }
  /*
   * I les hores que vénen, enganxades a la temperatura d'ara: la correcció de
   * les estacions s'hi va esvaint. Les xifres són a `fadeNow()`. Si no hi ha
   * cap estació a prop, «ara» és el model sol i no corregeix res.
   */
  if (now && !now.modelOnly) {
    const at = new Date(now.at).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', 'T').slice(0, 16);
    ({ hourly, daily } = fadeNow(hourly, daily, { t: now.t, at }));
  }

  return {
    hourly,
    rawTemps,
    daily,
    models,
    nModels: models.length,
    altitudeCorrectionM: dAlt !== 0 ? Math.round(dAlt) : null,
    issuedAt: snap.fetchedAt,
    source: snap.source,
    skillWeighted: false,
    nowRadar,
    biasCorrection: biasCorrection ? { ...biasCorrection, from: bias!.data.from, to: bias!.data.to } : null,
  };
}

/** `AAAA-MM-DD` més o menys uns dies. */
function addDaysIso(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ── Avisos oficiales ────────────────────────────────────────────────────────

/*
 * Les formes i el criteri viuen a `warning-stack.ts`, que no importa res.
 *
 * Aquest fitxer importa l'emmagatzematge, així que res del que hi ha aquí dins
 * es pot provar sense aixecar mitja aplicació — i decidir quin avís veu el
 * lector i quin no és justament la part del web que més val la pena poder
 * comprovar. Es torna a exportar des d'aquí perquè qui ja demanava `Warning` o
 * `WarningGroup` a `@/lib/weather` ho segueixi tenint al mateix lloc.
 */
export type { Warning, WarningGroup, WarningLevel, WarningStack } from './warning-stack';
export { groupWarnings, stackWarnings, thresholdParam } from './warning-stack';
export type { WarningZone, WarningZones } from './warning-zones';

/**
 * Avisos vigentes para una ubicación.
 *
 * La asignación viene hecha por geometría desde el worker: los polígonos de
 * AEMET no siguen los límites comarcales, así que emparejar por nombre de zona
 * daría avisos a municipios que no los tienen — y en un aviso de seguridad, un
 * falso positivo cuesta tanto como un falso negativo.
 */
export async function warningsFor(loc: Location): Promise<Warning[]> {
  const snap = await snapshot<Warning[]>('warnings');
  if (!snap) return [];
  const now = Date.now();
  return snap.data
    .filter((w) => w.locationIds.includes(loc.id) && Date.parse(w.expires) > now)
    .sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
}

/**
 * Quan es va consultar l'AEMET per última vegada. Una llista d'avisos buida no
 * diu res sense aquesta hora: pot voler dir «no n'hi ha» o «fa un dia que no es
 * mira». La fa servir el feed de `/api/lloc`.
 */
export async function warningsCheckedAt(): Promise<string | null> {
  const snap = await snapshot<Warning[]>('warnings');
  return snap?.fetchedAt ?? null;
}

/**
 * Els avisos de pluja i de tempesta d'un lloc, amb les hores en hora de Madrid.
 *
 * És el que necessita `narrativeFor()` per no escriure «sempre feble» sota un
 * avís taronja. Les hores del CAP porten el desplaçament (`+02:00`) i es
 * converteixen de veritat, com a `WarningBanner`: tallar la cadena donaria bé
 * mentre AEMET emeti en hora local, i el dia que emetés en UTC la frase
 * situaria l'avís dues hores fora de lloc sense que res fallés.
 *
 * El verd no hi entra: no és un avís, i a la pàgina no s'ensenya.
 */
export function rainWarningsOf(warnings: Warning[]): RainWarning[] {
  const local = (iso: string) => new Date(iso)
    .toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' })
    .replace(' ', 'T')
    .slice(0, 13);
  return warnings
    .filter((w) => (w.phenomenon === 'PR' || w.phenomenon === 'TO') && w.level !== 'verd')
    .map((w) => ({
      level: w.level as RainWarning['level'],
      phenomenon: w.phenomenon as RainWarning['phenomenon'],
      from: local(w.onset),
      to: local(w.expires),
    }));
}

/**
 * El contorn de les 21 zones de Meteoalerta.
 *
 * **Només el llegeix el mapa que es pot moure.** Va a un fitxer a part de
 * `warnings.json` justament per això: aquell el llegeixen les 4.293 fitxes de
 * poble i cap no dibuixa geometria. El porquè, a `warning-zones.ts`.
 */
export async function warningZones(): Promise<WarningZones | null> {
  const snap = await snapshot<WarningZones>(WARNING_ZONES_SHARD);
  return snap?.data ?? null;
}

/** Todos los avisos vigentes, para la portada y la página de comarca. */
export async function activeWarnings(): Promise<Warning[]> {
  const snap = await snapshot<Warning[]>('warnings');
  if (!snap) return [];
  const now = Date.now();
  return snap.data.filter((w) => Date.parse(w.expires) > now);
}

// ── Histórico y clima de la estación de referencia ──────────────────────────

/**
 * Rosa de los vientos de una estación, 16 sectores.
 *
 * La construye el worker de histórico a partir de la dirección de la racha
 * máxima de cada día de toda la serie. Ver el componente WindRose para qué
 * contesta y qué no.
 */
export interface WindRose {
  sectors: Array<{
    deg: number;
    label: string;
    days: number;
    /** Fracción de días, 0–1. */
    share: number;
    gustMean: number | null;
    gustMax: number | null;
  }>;
  days: number;
  prevailing: { label: string; share: number } | null;
  /** Altura del anemómetro en metros: a 2 m el viento es más flojo que a 10. */
  heightM: number;
}

export interface StationHistory {
  station: string;
  daily: Array<{
    day: string; tMax: number | null; tMin: number | null; tMean: number | null;
    tRange: number | null; rhMean: number | null; precip: number | null;
    precipMax1h: number | null; gust: number | null; pressure: number | null; solar: number | null;
    snowDepth: number | null; snowNew: number | null;
  }>;
  records: {
    tMaxAbs: { value: number; date: string; hour?: string } | null;
    tMinAbs: { value: number; date: string; hour?: string } | null;
    precipMaxDay: { value: number; date: string } | null;
    precipMax1h: { value: number; date: string } | null;
    gustMax: { value: number; date: string; hour?: string } | null;
    /** Espesor de nieve más alto de la serie. Solo en las 24 estaciones que lo miden. */
    snowMax: { value: number; date: string; hour?: string } | null;
    /**
     * La ratxa seca més llarga, i **sobre quants anys sencers** s'ha buscat.
     *
     * No sobre la sèrie entera a posta: un any amb dies perduts en surt amb les
     * ratxes partides, i com que els anys perduts són els vells, el rècord se
     * n'aniria sempre als recents. Ver `longestDrySpell` al worker.
     */
    drySpell?: {
      days: number; from: string; to: string;
      /** Anys sencers on s'ha pogut buscar, i anys que la sèrie té. */
      years: number; ofYears: number;
    } | null;
    since: string | null;
    days: number;
  };
  normals: Array<{
    month: number;
    tMean: number | null;
    precip: number | null;
    /** Anys amb mitjana de temperatura d'aquell mes. */
    years: number;
    /**
     * Anys amb total de pluja, que no són els mateixos.
     *
     * Van a part perquè comptant-los junts, una estació amb termòmetre i sense
     * pluviòmetre dividia una suma de zero entre els anys de la temperatura i
     * publicava «hi sol ploure 0 mm» els dotze mesos. Pot faltar en un fitxer
     * publicat abans que el camp existís.
     */
    precipYears?: number;
  }>;
  counters: {
    summerDays: { month: number; year: number };
    hotDays: { month: number; year: number };
    tropicalNights: { month: number; year: number };
    frostDays: { month: number; year: number };
    rainDays: { month: number; year: number };
    precip: { month: number; year: number };
  };
  monthAnomaly: number | null;
  /**
   * Dónde queda el mes en curso entre los mismos días de todos los años.
   *
   * Es lo que contesta «este septiembre es más cálido que los diez anteriores?»
   * sin comparar cinco días contra treinta, que es lo que hace `monthAnomaly`.
   * Null mientras el mes no llegue a cinco días medidos o la serie a diez años
   * comparables. Lo calcula `monthProgressOf` en el worker, que es el único
   * sitio donde está la serie entera.
   */
  monthProgress: MonthProgress | null;
  /**
   * Quanta aigua porta l'any, contra la que en portaven els altres a la mateixa
   * data. Anual i no mensual: ver `rainProgressOf`. Pot faltar en un fitxer
   * publicat abans que el camp existís.
   */
  rainProgress?: RainProgress | null;
  /** Com solen ser la màxima i la mínima d'aquests dies. Ver `daySpreadsOf`. */
  spreads?: DaySpread[];
  dryStreak: number;
  /** De dónde vienen las rachas. Null si la estación no mide viento. */
  rose: WindRose | null;
  /** Última medida de nieve. Null cuando la estación no tiene sensor. */
  snow: { depthCm: number; newCm: number | null; day: string } | null;
}

/** Histórico de la estación de referencia de una ubicación. */
export async function historyFor(loc: Location): Promise<StationHistory | null> {
  if (!loc.stationRef) return null;
  return historyOfStation(loc.stationRef.codi);
}

/**
 * Todo el histórico, para las páginas que comparan estaciones entre ellas.
 *
 * Son dos megas y **solo lo piden cuatro URL**: `/neu`, `/bolets`,
 * `/senderisme` y `/nautica`. Cualquier página que hable de un sitio concreto
 * usa `historyOfStation`, que se baja diez kilobytes. La diferencia entre esas
 * dos llamadas es la que agotó el almacén: ver `src/lib/shards.ts`.
 */
export async function allHistory(): Promise<StationHistory[]> {
  return (await snapshot<StationHistory[]>('xema-history'))?.data ?? [];
}

/**
 * Histórico de una estación.
 *
 * Su propio trozo, no una búsqueda dentro del monolito. Es la única forma de
 * que la ficha de un pueblo pague por una estación y no por las 189.
 */
export async function historyOfStation(codi: string): Promise<StationHistory | null> {
  return (await snapshot<StationHistory>(historyShard(codi)))?.data ?? null;
}

/** Observación actual de una estación concreta, sin corrección de altitud. */
export async function observationOfStation(codi: string): Promise<RawObservation | null> {
  const snap = await snapshot<RawObservation[]>('xema-current');
  return snap?.data.find((o) => o.station === codi) ?? null;
}

// ── Astronomía ──────────────────────────────────────────────────────────────

export interface Astronomy {
  sunrise: Date | null;
  sunset: Date | null;
  solarNoon: Date;
  dawn: Date | null;
  dusk: Date | null;
  daylightMinutes: number | null;
  daylightDeltaMinutes: number | null;
  moon: { phase: number; illumination: number; name: string; age: number };
  nextNewMoon: Date;
  nextFullMoon: Date;
  /**
   * Qué fracción del día solar ha transcurrido: 0 al amanecer, 1 al atardecer.
   *
   * Se calcula aquí y no en el componente porque depende del reloj, y la hora
   * del reloj es un dato. Un componente que la lee por su cuenta deja de ser
   * puro y su resultado cambia entre el marcado del servidor y el del cliente.
   */
  dayFraction: number | null;
}

/**
 * Sol y luna del día para esta ubicación. Se calcula, no se pide: es exacto,
 * gratis y da fase lunar y crepúsculos, que ninguna API meteorológica ofrece.
 */
export function astronomyFor(loc: Location, date = new Date(), lang: Lang = 'ca'): Astronomy | null {
  if (loc.lat == null || loc.lon == null) return null;
  const t = sunTimes(date, loc.lat, loc.lon);
  const events = nextMoonEvents(date);

  const rise = t.sunrise?.getTime();
  const set = t.sunset?.getTime();
  const dayFraction = rise != null && set != null && set > rise
    ? Math.max(0, Math.min(1, (Date.now() - rise) / (set - rise)))
    : null;

  return {
    ...t,
    moon: moonPhase(date, lang),
    nextNewMoon: events.newMoon,
    nextFullMoon: events.fullMoon,
    dayFraction,
  };
}

// ── Calidad del aire ────────────────────────────────────────────────────────

interface AirCellData { values: Partial<Record<AirSlug, Array<number | null>>> }
/**
 * Una celda sola, que es lo único que necesita la ficha de un pueblo.
 *
 * El fichero con las 372 lo sigue escribiendo el worker —es el que documenta
 * `/dades`— pero la aplicación ya no lo lee desde ninguna página.
 */
interface AirCellShard {
  times: string[];
  cell: AirCellData;
  cellDeg: number;
  /** Les estacions que corregeixen el NO₂ prop d'aquesta cel·la. Vegeu `air-correction.ts`. */
  no2?: { donors: No2Donor[]; from: string; to: string };
}

export interface PollenReading {
  slug: AirSlug;
  nom: string;
  value: number;
  level: PollenLevel;
}

export interface AirQuality {
  /** Índice europeo ahora mismo. Es el número que encabeza el bloque. */
  aqi: number | null;
  /** Contaminante que determina el índice: el AQI europeo es el peor subíndice, no una media. */
  driver: { slug: AirSlug; nom: string; value: number } | null;
  pollutants: Array<{ slug: AirSlug; nom: string; curt: string; value: number; unit: string; decimals: number }>;
  pollen: PollenReading[];
  /** Máximo del índice por día, para saber si mañana empeora. */
  daily: Array<{ date: string; max: number; maxHour: string }>;
  /** Serie horaria del índice, para el perfil de las próximas 24 h. */
  hourly: Array<{ time: string; aqi: number | null }>;
  /** Lado de la celda en km, para poder decir a qué resolución es el dato. */
  cellKm: number;
  /**
   * Si el NO₂ —i per tant l'índex— va corregit amb les estacions del voltant,
   * quina estació hi pesa més. Null: és CAMS sol.
   */
  no2Corrected: (No2Correction & { from: string; to: string }) | null;
  observedAt: string;
  issuedAt: string;
  source: string;
}

/**
 * Calidad del aire de la celda que contiene esta ubicación.
 *
 * Devuelve la celda de 0,1° porque **esa es la resolución real de CAMS**.
 * Presentar el mismo número como si fuera de este núcleo en concreto sería
 * fingir una precisión de barrio que el modelo no tiene, y aquí eso se dice en
 * la propia página en vez de esconderse.
 */
export async function airQualityFor(loc: Location, lang: Lang = 'ca'): Promise<AirQuality | null> {
  if (loc.lat == null || loc.lon == null) return null;
  // Solo su celda. El fichero con las 372 pesa un mega y medio, y una ficha
  // usa una: ver `src/lib/shards.ts`.
  const snap = await snapshot<AirCellShard>(airShard(airCellKey(loc.lat, loc.lon)));
  if (!snap) return null;

  const cell = snap.data.cell;
  if (!cell) return null;

  const times = snap.data.times;
  const i = nowIndex(times);

  /*
   * El NO₂ al punt exacte de la fitxa, no a la cel·la: les estacions de la
   * XVPCA del voltant diuen quant s'equivoca CAMS per aquí. Es corregeix la
   * sèrie sencera —concentració, subíndex i índex— abans de llegir-ne res, així
   * que l'índex, qui el marca, el perfil i els màxims diaris surten tots del
   * mateix número. Vegeu `src/lib/air-correction.ts`.
   */
  const corr = snap.data.no2 ? no2Correction(loc.lat, loc.lon, snap.data.no2.donors) : null;
  const values: AirCellData['values'] = corr ? { ...cell.values } : cell.values;
  if (corr && cell.values.no2) {
    const no2 = cell.values.no2.map((v) => (v == null ? null : Math.round(correctNo2(v, corr.logRatio) * 10) / 10));
    const sub = no2.map((v) => (v == null ? null : Math.round(no2SubIndex(v))));
    values.no2 = no2;
    values.aqi_no2 = sub;
    values.aqi = (cell.values.aqi ?? []).map((a, k) => (sub[k] == null ? a : aqiWithNo2(a, {
      pm2_5: cell.values.aqi_pm2_5?.[k] ?? null,
      pm10: cell.values.aqi_pm10?.[k] ?? null,
      no2: cell.values.aqi_no2?.[k] ?? null,
      o3: cell.values.aqi_o3?.[k] ?? null,
    }, sub[k]!)));
  }
  const at = (slug: AirSlug, idx = i): number | null => values[slug]?.[idx] ?? null;

  const aqi = at('aqi');

  // El AQI europeo no es una media de contaminantes: es el **peor** de sus
  // subíndices. Decir cuál manda es lo que convierte un número en información
  // accionable — no es lo mismo un 62 por ozono en una tarde de julio que un 62
  // por NO2 en hora punta.
  let driver: AirQuality['driver'] = null;
  for (const sub of SUB_INDICES) {
    const v = at(sub);
    const target = SUB_INDEX_OF[sub];
    if (v == null || !target) continue;
    if (!driver || v > driver.value) {
      driver = { slug: target, nom: AIR_VARIABLES[target].nom[lang], value: v };
    }
  }

  const pollutants = POLLUTANTS
    .map((slug) => {
      const value = at(slug);
      const def = AIR_VARIABLES[slug];
      return value == null ? null : {
        // `curt` es una fórmula (NO₂, PM10) igual en las dos lenguas, salvo «Pols»,
        // que es palabra y lleva su `curtEs`: ver `airShort()`.
        slug, nom: def.nom[lang],
        curt: airShort(slug, lang),
        value, unit: def.unit, decimals: def.decimals,
      };
    })
    .filter((p): p is NonNullable<typeof p> => p != null);

  // El polvo mineral solo se muestra cuando de verdad hay intrusión. Una fila
  // que pone 2 µg/m³ los 300 días que no hay calima no informa de nada y le
  // quita sitio a lo que sí.
  const filteredPollutants = pollutants.filter((p) => p.slug !== 'dust' || p.value >= 10);

  const pollen: PollenReading[] = POLLENS
    .map((slug) => {
      const value = at(slug);
      if (value == null) return null;
      const level = pollenLevel(slug, value);
      return level ? { slug, nom: AIR_VARIABLES[slug].nom[lang], value, level } : null;
    })
    .filter((p): p is PollenReading => p != null)
    .sort((a, b) => b.value - a.value);

  // Máximo diario del índice: la pregunta útil no es cómo está ahora sino si
  // mañana conviene salir a correr.
  const byDay = new Map<string, Array<{ time: string; v: number }>>();
  times.forEach((t, idx) => {
    const v = values.aqi?.[idx];
    if (v == null) return;
    const day = t.slice(0, 10);
    const arr = byDay.get(day) ?? [];
    arr.push({ time: t, v });
    byDay.set(day, arr);
  });
  const daily = [...byDay].map(([date, vs]) => {
    const worst = vs.reduce((a, b) => (b.v > a.v ? b : a));
    return { date, max: worst.v, maxHour: worst.time };
  });

  const hourly = times.slice(i, i + 24).map((time, k) => ({ time, aqi: at('aqi', i + k) }));

  return {
    aqi,
    driver,
    pollutants: filteredPollutants,
    pollen,
    daily,
    hourly,
    // 0,1° de latitud son 11,1 km; de longitud, a 41,5° N, unos 8,3. Se da el
    // lado mayor: redondear a la baja vendería más precisión de la que hay.
    cellKm: Math.round(snap.data.cellDeg * 111),
    no2Corrected: corr && snap.data.no2 ? { ...corr, from: snap.data.no2.from, to: snap.data.no2.to } : null,
    observedAt: times[i] ?? '',
    issuedAt: snap.fetchedAt,
    source: snap.source,
  };
}

// ── Radar ───────────────────────────────────────────────────────────────────

export interface RadarFrame {
  time: number;
  local: string;
  /**
   * D'on surt aquest marc.
   *
   * `past` i `nowcast` són del radar —observació i, si algun dia la font en
   * torna, extrapolació—. Hi havia un tercer valor, `forecast`, per al camp de
   * pluja de la predicció; es va deixar de fer el 29 de setembre de 2026.
   */
  kind: 'past' | 'nowcast';
}

export interface RadarData {
  frames: RadarFrame[];
  grid: TileGrid;
  colorScheme: number;
  tiles: Array<{ x: number; y: number }>;
}

/**
 * Marcos de radar disponibles. Null mientras el worker no haya corrido nunca.
 *
 * La antigüedad de la última imagen observada se calcula aquí y no en la página:
 * la hora del reloj es un dato, y los datos entran por esta capa.
 */
export async function radar(): Promise<(RadarData & {
  fetchedAt: string;
  source: string;
  /** Minutos desde la última imagen **observada**, no desde el nowcast. */
  ageMin: number | null;
  lastObserved: RadarFrame | null;
}) | null> {
  const snap = await snapshot<RadarData>('radar');
  if (!snap || !snap.data.frames?.length) return null;

  const lastObserved = snap.data.frames.filter((f) => f.kind === 'past').at(-1) ?? null;
  return {
    ...snap.data,
    fetchedAt: snap.fetchedAt,
    source: snap.source,
    lastObserved,
    ageMin: lastObserved ? Math.round((Date.now() - lastObserved.time * 1000) / 60_000) : null,
  };
}

/**
 * El radar europeu amb la previsió de dues hores, o null si no n'hi ha o és
 * vell: llavors el mapa fa servir el de reserva, que és un altre camí sencer.
 */
export async function operaRadar(): Promise<{ time: number; ageMin: number } | null> {
  const snap = await snapshot<OperaIndex>(OPERA_INDEX).catch(() => null);
  if (!snap?.data?.time) return null;
  const ageMin = Math.round((Date.now() - snap.data.time * 1000) / 60_000);
  return ageMin <= OPERA_MAX_AGE_MIN ? { time: snap.data.time, ageMin } : null;
}

/** El radar d'una fitxa. Vegeu `RainNearby.tsx`. */
export interface RainNearby {
  grid: TileGrid;
  tiles: Array<{ x: number; y: number }>;
  /** L'instant del marc de tessel·les, que és l'adreça de les imatges. */
  frameTime: number;
  /** El del radar europeu, quan és el que s'ensenya. */
  operaTime: number | null;
  /** L'hora de la imatge, local. */
  at: string;
  near: { km: number; deg: number } | null;
  soon: (Pick<SoonVerdict, 'kind' | 'level'> & { startAt: string; inMin: number; endAt: string | null }) | null;
  /** La primera de les tres hores següents en què la predicció posa pluja. */
  modelAt: string | null;
  /** Si el cel d'ara de la fitxa és de pluja: el titular i la targeta han de dir el mateix. */
  wetNow: boolean;
  /** La predicció no posa pluja ni ara ni a les dues hores següents. */
  modelDry: boolean;
  preview: boolean;
}

/** Els mil·límetres d'una hora a partir dels quals la predicció «posa pluja». */
const MODEL_RAIN_MM = 0.2;
const MODEL_HOURS = 3;

/**
 * El que el radar té a dir d'un lloc, o null si no hi té res a dir: ni plou a
 * prop ni s'espera pluja en tres hores.
 *
 * Tot surt de la mateixa font que la imatge: o el radar europeu, quan la
 * previsió és pública o es demana amb `?futur=1`, o el de reserva. Barrejats,
 * la frase diria «pluja a 8 km» damunt d'un mapa que no en té.
 */
export async function rainNearby(
  loc: Location, forecast: LocationForecast | null, preview: boolean,
): Promise<RainNearby | null> {
  if (!loc.forecastPointId) return null;
  const wantOpera = NOWCAST_PUBLIC || preview;
  const [tiles, now, opera] = await Promise.all([
    radar(),
    snapshot<RadarNow>(RADAR_NOW_SHARD),
    wantOpera ? snapshot<OperaPoints>(OPERA_POINTS).catch(() => null) : null,
  ]);
  if (!tiles?.lastObserved) return null;

  const nowS = Date.now() / 1000;
  const local = (s: number) => new Date(s * 1000).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', 'T');
  const nowIso = localNowHour();
  const i = forecast?.hourly.findIndex((h) => h.time.slice(0, 13) === nowIso) ?? -1;
  const modelAt = i < 0 ? null
    : forecast!.hourly.slice(i + 1, i + 1 + MODEL_HOURS).find((h) => (h.precipitation ?? 0) >= MODEL_RAIN_MM)?.time ?? null;
  const common = { grid: tiles.grid, tiles: tiles.tiles, frameTime: tiles.lastObserved.time, modelAt,
    wetNow: i >= 0 && isWet(forecast!.hourly[i].weatherCode),
    modelDry: i >= 0 && forecast!.hourly.slice(i, i + 3).every((h) => (h.precipitation ?? 0) < 0.1),
  };

  const o = opera?.data;
  if (o && (nowS - o.time) / 60 <= OPERA_MAX_AGE_MIN) {
    const [series, km, deg] = o.points[loc.forecastPointId] ?? [null, null, null];
    const v = series ? verdictOf(series) : null;
    const near = km != null && deg != null ? { km, deg } : null;
    if (!v && !near && !modelAt) return null;
    const startS = v ? o.time + v.start * STEP_S : 0;
    // Un final que ja ha passat mentre arribava la imatge no és cap final.
    const endS = v?.end != null ? o.time + v.end * STEP_S : 0;
    return {
      ...common,
      operaTime: o.time,
      at: local(o.time),
      near,
      soon: v && {
        kind: v.kind,
        level: v.level,
        startAt: local(startS),
        inMin: Math.max(0, Math.round((startS - nowS) / 300) * 5),
        endAt: endS > nowS + 120 ? local(endS) : null,
      },
      preview,
    };
  }

  if (!now || (Date.now() - Date.parse(now.data.at)) / 60_000 > RADAR_NOW_MAX_AGE_MIN) return null;
  const a = now.data.around?.[loc.forecastPointId];
  if (!a && !modelAt) return null;
  return {
    ...common,
    operaTime: null,
    at: local(tiles.lastObserved.time),
    near: a ? { km: a[0], deg: a[1] } : null,
    soon: null,
    preview: false,
  };
}

/**
 * El camp de vent: una graella d'u i v per hora, desada com un PNG. Null
 * mentre el worker no hagi corregut mai.
 *
 * Només en torna les hores **que encara no han passat**. El worker en calcula
 * dotze quan corre, i entre una volta i la següent el rellotge avança: sense
 * aquest filtre, el mapa oferiria com a futur una hora que ja s'ha viscut.
 *
 * I les que porten un instant que no és un número es queden fora, encara que
 * tinguin la graella feta. `time` és la clau amb què el mapa busca l'hora que
 * toca: amb un índex on totes valguin `null` —va passar al camp de pluja que
 * es pintava fins al setembre de 2026—, totes les hores serien la mateixa. Així
 * un índex dolent que ja estigui publicat no arriba a la pàgina.
 */
export async function windField(): Promise<WindIndex | null> {
  const snap = await snapshot<WindIndex>(windShard());
  if (!snap?.data?.hours?.length) return null;
  const now = localNowHour();
  const hours = snap.data.hours.filter(
    (h) => Number.isFinite(h.time) && h.iso.slice(0, 13) > now,
  );
  return hours.length ? { ...snap.data, hours } : null;
}

// ── Frescura de las fuentes ─────────────────────────────────────────────────

export interface FreshnessEntry {
  source: string;
  lastSuccessAt: string;
  lastDataTs: string | null;
  stalenessLimitMin: number;
  rows: number;
  apiCalls: number;
  error?: string;
  /**
   * L'últim error d'aquesta font, encara que després anés bé.
   *
   * Sobreviu a les execucions correctes a posta: sense això, un worker que
   * falla una vegada i a la volta següent ja va bé no deixa cap rastre, i el
   * registre d'Actions caduca. El perquè és a `scripts/lib/store.ts`.
   */
  lastError?: string;
  lastErrorAt?: string;
  /** Dies recents que la font no ha publicat. Vegeu `networkGaps()` a `xema-history.ts`. */
  gaps?: string[];
  /** Quan caduca la clau d'aquesta font, si en té una que caduqui. */
  credentialExpiresAt?: string | null;
}

/**
 * Estado de cada fuente, para el panel público.
 *
 * Una entrada por worker y no un fichero compartido: dos workers que publiquen
 * a la vez se borraban la entrada el uno al otro, y esta página llegó a decir
 * que los avisos eran de hace diecisiete horas un minuto después de
 * refrescarlos. El porqué está en `src/lib/shards.ts`.
 *
 * Se piden las nueve, y las que no estén salen igualmente: un worker que nunca
 * ha publicado es una cosa que este panel tiene que decir, no callar.
 */
/**
 * La comparativa de temperatura: un sol fitxer petit, que només llegeix
 * `/dades/encert`. El què es mesura és a `temperature-compare.ts`.
 */
export async function temperatureCompare(): Promise<{ data: CompareScores; fetchedAt: string } | null> {
  const snap = await snapshot<CompareScores>(COMPARE_SHARD);
  if (!snap?.data?.scored?.length) return null;
  return { data: snap.data, fetchedAt: snap.fetchedAt };
}

/** La màxima i la mínima de la fitxa contra qui publica la seva predicció. Vegeu `rivalsWindow()`. */
export async function rivalsScores(): Promise<RivalsWindow | null> {
  return (await snapshot<RivalsWindow>(rivalsShard()).catch(() => null))?.data ?? null;
}

export async function freshness(): Promise<Array<
  FreshnessEntry & {
    stale: boolean; ageMin: number | null; missing?: true;
    /**
     * Dies que li queden a la clau d'aquesta font, si en té una que caduqui.
     *
     * Es calcula aquí i no a la pàgina per la mateixa raó que `ageMin`: un
     * `Date.now()` dins d'un component fa saltar `react-hooks/purity`, i el
     * lint és un error. L'hora del rellotge és una dada i arriba per props.
     */
    keyDaysLeft: number | null;
  }
>> {
  const entries = await Promise.all(
    FRESHNESS_SOURCES.map(async (source) => ({
      source,
      entry: await plainJson<FreshnessEntry>(freshnessShard(source)),
    })),
  );

  const now = new Date();
  return entries.map(({ source, entry }) => {
    if (!entry) {
      return {
        source,
        lastSuccessAt: '',
        lastDataTs: null,
        stalenessLimitMin: 0,
        rows: 0,
        apiCalls: 0,
        ageMin: null,
        stale: true,
        keyDaysLeft: null,
        missing: true as const,
      };
    }
    const ageMin = entry.lastDataTs
      ? Math.round((Date.now() - instantOf(entry.lastDataTs)) / 60_000)
      : null;
    const exp = entry.credentialExpiresAt;
    const keyDaysLeft = exp
      ? Math.round((Date.UTC(
        Number(exp.slice(0, 4)), Number(exp.slice(5, 7)) - 1, Number(exp.slice(8, 10)),
      ) - Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())) / 86_400_000)
      : null;
    return {
      ...entry, ageMin, keyDaysLeft,
      stale: ageMin != null && ageMin > entry.stalenessLimitMin,
    };
  });
}

export { ALL_VARIABLES, VARIABLES };
