import { msToKmh } from './variables.ts';
import { codeLabel, codeLong, dailySummaryCode, weatherCode } from './weather-codes.ts';
import { dayName, num, relativeDay, theHour } from './format.ts';
import { LEVEL_RANK } from './warning-stack.ts';
import type { CurrentConditions, HourlyPoint, LocationForecast } from './forecast-types.ts';
import type { Lang } from './lang.ts';

/**
 * Del dato a la frase.
 *
 * El diagnóstico que justifica este fichero: la web tenía los datos bien y
 * seguía costando leerla. Quien entra desde Google quiere **una frase** —
 * «avui sol i 30 °C, la pluja arriba cap a les cinco»— y lo que encontraba era
 * un meteograma de 48 horas y una tabla de 48 filas. Los datos estaban; el
 * trabajo de interpretarlos se le dejaba al lector.
 *
 * Cuatro reglas, todas heredadas de describe.ts porque allí ya funcionaron:
 *
 *  1. **Plantillas deterministas, nunca un modelo en tiempo de ejecución.** Con
 *     4.293 páginas, un generativo produce cuatro mil afirmaciones que nadie ha
 *     comprobado. Aquí cada frase sale de un número que está en el fichero.
 *  2. **Si el dato no está, la frase no se escribe.** Vale más un párrafo corto
 *     y cierto que uno largo con rellenos.
 *  3. **Ninguna frase promete más precisión que la fuente.** «Cap a les 17 h»,
 *     no «a les 17.00»: la predicción horaria no distingue el minuto, y
 *     escribirlo así sería fingir que sí.
 *  4. **Nada de leer el reloj aquí.** La hora en curso y el día llegan como
 *     argumentos. Es lo que permite probar este módulo y lo que evita que un
 *     componente deje de ser puro.
 *
 * Los imports llevan la extensión `.ts` explícita a propósito: este fichero lo
 * carga también `scripts/test-narrative.ts` con Node, y Node la exige. Sus cinco
 * dependencias son ficheros que no importan nada, así que la cadena se corta ahí
 * y no arrastra `node:fs`. Ver `src/lib/forecast-types.ts`.
 *
 * ## En castellano
 *
 * Cada función que escribe acepta un `lang` al final, `'ca'` por defecto. La
 * plantilla castellana es **otra plantilla**, no una traducción de la catalana:
 * misma información y mismas reglas de honestidad (sin adjetivo de intensidad
 * bajo un aviso, «no llega a mojar el suelo» solo por debajo de 1 mm), con la
 * gramática y el vocabulario de AEMET —«chubasco», «llovizna», «aviso naranja
 * por lluvias»— y el orden de la frase que pide el castellano. La rama catalana
 * no se toca: las pruebas comparan sus frases byte a byte.
 */

// ── Avisos oficiales ────────────────────────────────────────────────────────

/**
 * Un aviso oficial de lluvia o de tormenta, con las horas ya en hora de Madrid.
 *
 * `from` y `to` son `AAAA-MM-DDTHH` y las dos van incluidas, con el mismo
 * convenio que la serie horaria: la hora `T` es el tramo de `T` a `T+1`. Un aviso
 * que AEMET emite hasta las 17:59:59 acaba en la hora `17`.
 *
 * La conversión desde el CAP la hace `rainWarningsOf()` en `weather.ts`: este
 * fichero no lee el reloj ni zonas horarias.
 */
export interface RainWarning {
  level: 'groc' | 'taronja' | 'vermell';
  /** `PR` pluja, `TO` tempesta. */
  phenomenon: 'PR' | 'TO';
  from: string;
  to: string;
}

/** Los avisos que tocan alguna hora del tramo. Comparación de cadenas: van en el mismo formato. */
function warningsOver(warnings: RainWarning[], from: string, to: string): RainWarning[] {
  const a = from.slice(0, 13);
  const b = to.slice(0, 13);
  return warnings.filter((w) => w.from <= b && w.to >= a);
}

/** El que manda: el nivel más alto y, a igualdad, el de lluvia antes que el de tormenta. */
function strongest(warnings: RainWarning[]): RainWarning {
  return warnings.reduce((a, b) => {
    const d = LEVEL_RANK[b.level] - LEVEL_RANK[a.level];
    if (d !== 0) return d > 0 ? b : a;
    return a.phenomenon === 'PR' ? a : b;
  });
}

/** El nivel en castellano, como lo dice AEMET: «aviso naranja». */
const NIVEL: Record<RainWarning['level'], string> = { groc: 'amarillo', taronja: 'naranja', vermell: 'rojo' };

function warningPhrase(w: RainWarning, lang: Lang = 'ca'): string {
  // AEMET escribe el fenómeno en plural: «aviso naranja por lluvias», «por tormentas».
  if (lang === 'es') return `aviso ${NIVEL[w.level]} por ${w.phenomenon === 'PR' ? 'lluvias' : 'tormentas'}`;
  return `avís ${w.level} per ${w.phenomenon === 'PR' ? 'pluja' : 'tempesta'}`;
}

/**
 * El nombre del cielo sin el adjetivo de intensidad, cuando hay aviso.
 *
 * «Pluja feble» y «Ruixats febles» son la intensidad **del punto de rejilla del
 * modelo**, y un modelo no resuelve la tormenta que descarga en un valle y no en
 * el de al lado. El 29 de septiembre de 2026 la ficha de Malgrat decía «Pluja
 * feble» debajo de un aviso naranja de 150 mm en doce horas y con el radar en
 * rojo encima del pueblo: las dos cosas eran ciertas y juntas se leían como que
 * una de las dos mentía. Con aviso, el nombre se queda en «Pluja» o «Ruixats» y
 * la intensidad la dice el aviso.
 *
 * Null cuando el código no es de lluvia —la tormenta, la nieve y el cielo no
 * llevan una intensidad que el aviso contradiga— y cuando ya es lluvia fuerte
 * (65, 82): «Pluja forta» debajo de un aviso dice lo mismo que el aviso.
 */
export function unratedRainLabel(code: number | null, lang: Lang = 'ca'): string | null {
  if (code == null || code === 65 || code === 82) return null;
  const { group } = weatherCode(code);
  const es = lang === 'es';
  if (group === 'showers') return es ? 'Chubascos' : 'Ruixats';
  if (group === 'rain' || group === 'drizzle') return es ? 'Lluvia' : 'Pluja';
  return null;
}

/** Si algún aviso de lluvia o tormenta cubre esta hora de la serie. */
export function rainWarnedAt(warnings: RainWarning[], time: string): boolean {
  return warningsOver(warnings, time, time).length > 0;
}

/** Si algún aviso de lluvia o tormenta toca alguna hora de este día (`AAAA-MM-DD`). */
export function rainWarnedOn(warnings: RainWarning[], date: string): boolean {
  return warningsOver(warnings, `${date}T00`, `${date}T23`).length > 0;
}

/**
 * El nombre que lleva el icono de una hora o de un día: el de siempre o, con
 * aviso encima, el que no dice intensidad. Null cuando no hay que cambiarlo, y
 * entonces el icono pone el suyo.
 *
 * El texto de la tabla ya lo hacía; el `alt` del icono no, y un lector de
 * pantalla seguía leyendo «Pluja feble» debajo de un aviso naranja.
 */
export function warnedIconLabel(code: number | null, warned: boolean, lang: Lang = 'ca'): string | null {
  return warned ? unratedRainLabel(code, lang) : null;
}

// ── Franjas del día ─────────────────────────────────────────────────────────

/**
 * Las cuatro franjas del día en catalán.
 *
 * Cuatro cifras en lugar de veinticuatro. Para la mayoría de las consultas
 * —«plourà a la tarda?»— la franja es exactamente la resolución que se necesita,
 * y la tabla horaria se queda para quien quiera el detalle.
 *
 * Los cortes no son simétricos porque el día tampoco lo es: la tarda catalana
 * llega hasta el vespre y la matinada es corta. Un reparto en cuartos de 6 h
 * pondría las 19 h en «nit», que no es lo que nadie entiende.
 */
export const DAY_PARTS = [
  { key: 'matinada', nom: 'Matinada', nomEs: 'Madrugada', from: 0, to: 5 },
  { key: 'mati', nom: 'Matí', nomEs: 'Mañana', from: 6, to: 12 },
  { key: 'tarda', nom: 'Tarda', nomEs: 'Tarde', from: 13, to: 19 },
  { key: 'nit', nom: 'Nit', nomEs: 'Noche', from: 20, to: 23 },
] as const;

/** «de madrugada», «por la mañana»: la preposición de cada franja en castellano. */
const PARTE_ES: Record<string, string> = {
  matinada: 'de madrugada', mati: 'por la mañana', tarda: 'por la tarde', nit: 'por la noche',
};

/** Si `relativeDay` ha devuelto un nombre de día y no «hoy», «mañana»… */
function isWeekdayEs(r: string): boolean {
  return !['hoy', 'mañana', 'pasado mañana', 'ayer'].includes(r);
}

export type DayPartKey = typeof DAY_PARTS[number]['key'];

export interface DayPart {
  key: DayPartKey;
  nom: string;
  /** Día natural al que pertenece, para poder rotular «demà a la tarda». */
  day: string;
  /** Etiqueta ya montada: «Avui a la tarda», «Demà al matí»; «Hoy por la tarde». */
  label: string;
  first: string;
  last: string;
  tMin: number | null;
  tMax: number | null;
  weatherCode: number | null;
  isDay: boolean;
  precip: number;
  precipProb: number;
  windMax: number | null;
  gustMax: number | null;
  uvMax: number | null;
}

/** «Avui a la tarda» / «Demà al matí» — con la preposición que le toca. */
function partLabel(key: DayPartKey, nom: string, day: string, today: string, lang: Lang = 'ca'): string {
  if (lang === 'es') {
    // «Hoy por la tarde», «Mañana de madrugada», «El jueves por la noche».
    const r = relativeDay(day, today, 'es');
    const when = isWeekdayEs(r) ? `el ${r}` : r;
    return `${when.charAt(0).toUpperCase()}${when.slice(1)} ${PARTE_ES[key]}`;
  }
  const when = relativeDay(day, today);
  const prep = key === 'mati' ? 'al matí' : `a la ${nom.toLowerCase()}`;
  // Cuando el día no es hoy ni mañana, relativeDay devuelve el nombre del día
  // («dijous») y ahí la preposición cambia: «dijous a la tarda», sin «el».
  return `${when.charAt(0).toUpperCase()}${when.slice(1)} ${prep}`;
}

/**
 * Agrega la serie horaria en franjas, desde la hora en curso.
 *
 * Se descartan las franjas con menos de dos horas de datos: media franja
 * agregada y presentada igual que una completa es una comparación falsa — la
 * «tarda» que solo cubre las 19 h no dice nada de la tarde.
 */
export function dayParts(
  hourly: HourlyPoint[],
  nowHour: string,
  today: string,
  maxParts = 5,
  lang: Lang = 'ca',
): DayPart[] {
  const from = Math.max(0, hourly.findIndex((h) => h.time.slice(0, 13) === nowHour));

  const buckets = new Map<string, HourlyPoint[]>();
  for (const h of hourly.slice(from)) {
    const hh = Number(h.time.slice(11, 13));
    const part = DAY_PARTS.find((p) => hh >= p.from && hh <= p.to);
    if (!part) continue;
    const key = `${h.time.slice(0, 10)}|${part.key}`;
    const arr = buckets.get(key) ?? [];
    arr.push(h);
    buckets.set(key, arr);
  }

  const out: DayPart[] = [];
  for (const [key, hs] of buckets) {
    if (hs.length < 2) continue;
    const [day, partKey] = key.split('|') as [string, DayPartKey];
    const def = DAY_PARTS.find((p) => p.key === partKey)!;

    const nums = (get: (h: HourlyPoint) => number | null): number[] =>
      hs.map(get).filter((v): v is number => v != null);

    const temps = nums((h) => h.temperature);
    const gusts = nums((h) => h.windGust);
    const winds = nums((h) => h.windSpeed);
    const probs = nums((h) => h.precipProbability);
    const uvs = nums((h) => h.uvIndex);

    out.push({
      key: partKey,
      nom: lang === 'es' ? def.nomEs : def.nom,
      day,
      label: partLabel(partKey, def.nom, day, today, lang),
      first: hs[0].time,
      last: hs[hs.length - 1].time,
      tMin: temps.length ? Math.min(...temps) : null,
      tMax: temps.length ? Math.max(...temps) : null,
      // El resumen de la franja usa la misma regla que el del día: un fenómeno
      // severo manda aunque dure una hora, y si no manda el cielo más frecuente.
      weatherCode: (() => {
        const c = dailySummaryCode(hs.map((h) => ({ code: h.weatherCode, isDay: h.isDay }))).code;
        return c >= 0 ? c : null;
      })(),
      isDay: hs.filter((h) => h.isDay).length > hs.length / 2,
      precip: Math.round(hs.reduce((s, h) => s + (h.precipitation ?? 0), 0) * 10) / 10,
      precipProb: probs.length ? Math.max(...probs) : 0,
      windMax: winds.length ? Math.max(...winds) : null,
      gustMax: gusts.length ? Math.max(...gusts) : null,
      uvMax: uvs.length ? Math.max(...uvs) : null,
    });
  }
  return out.slice(0, maxParts);
}

// ── Ventanas de lluvia ──────────────────────────────────────────────────────

/**
 * Intensidad de la precipitación, en milímetros por hora.
 *
 * Son los cortes **de la escala de AEMET**, no unos propios: débil hasta 2 mm/h,
 * moderada hasta 15, fuerte hasta 30, muy fuerte hasta 60 y torrencial por
 * encima. Se usan tal cual porque es la escala con la que se redactan los avisos
 * que la gente ya oye en la radio, y tener dos escalas distintas para lo mismo
 * es peor que no tener ninguna.
 *
 * La serie de Open-Meteo da milímetros **por hora**, así que el valor horario ya
 * es directamente la intensidad. No hay que dividir por nada, y conviene decirlo
 * porque el error de tratar el acumulado del tramo como intensidad convierte
 * cuatro gotas repartidas en cinco horas en «pluja moderada».
 */
export type RainIntensity = 'feble' | 'moderada' | 'forta' | 'molt forta' | 'torrencial';

const INTENSITY: Array<{ max: number; nom: RainIntensity }> = [
  { max: 2, nom: 'feble' },
  { max: 15, nom: 'moderada' },
  { max: 30, nom: 'forta' },
  { max: 60, nom: 'molt forta' },
  { max: Infinity, nom: 'torrencial' },
];

export function rainIntensity(mmPerHour: number): RainIntensity {
  return (INTENSITY.find((i) => mmPerHour <= i.max) ?? INTENSITY[INTENSITY.length - 1]).nom;
}

/** Los mismos cortes con los nombres de AEMET en castellano. */
const INTENSIDAD: Record<RainIntensity, string> = {
  feble: 'débil', moderada: 'moderada', forta: 'fuerte', 'molt forta': 'muy fuerte', torrencial: 'torrencial',
};

/**
 * El nombre de la intensidad para enseñarlo. `RainIntensity` es la clave —en
 * catalán, porque es la que viaja en el feed— y esto es la palabra de la página.
 */
export function intensityName(i: RainIntensity, lang: Lang = 'ca'): string {
  return lang === 'es' ? INTENSIDAD[i] : i;
}

export interface RainWindow {
  from: string;
  to: string;
  /** Acumulado de todo el tramo. */
  mm: number;
  prob: number;
  /** Horas que dura el tramo. */
  hours: number;
  /**
   * La hora que concentra el chaparrón, y cuánto cae en ella.
   *
   * Es el dato que faltaba. «Plou de 4 a 7» describe el tramo y esconde
   * justamente lo que hay que saber: a las cuatro pueden ser cuatro gotas y a
   * las seis una tromba. El acumulado del tramo tampoco lo dice — 12 mm
   * repartidos en cinco horas y 12 mm en una sola hora son dos días distintos.
   */
  peak: { time: string; mm: number };
  /** Intensidad de la hora punta, que es la que decide si hace falta refugio. */
  intensity: RainIntensity;
  /** La punta concentra buena parte del total: el tramo no es plano. */
  concentrated: boolean;
  /** Alguna hora del tramo con código de tormenta. */
  thunder: boolean;
}

/**
 * Cuándo empieza, cuándo para y cuándo aprieta.
 *
 * Es la pregunta que hoy se contesta recorriendo 48 filas a mano, y la respuesta
 * está entera en la serie. Tres detalles que cambian el resultado:
 *
 *  · **Se cuenta como lluvia también la probabilidad alta sin cantidad.** Un 70 %
 *    con 0,0 mm es un chubasco que el modelo sitúa cerca pero no encima; decir
 *    que no llueve sería quedarse con media respuesta.
 *  · **Los huecos de una hora se cosen.** «Plou de 5 a 6, para a les 6 i torna a
 *    les 7» describe la aritmética del modelo, no el día de nadie.
 *  · **Se guarda la hora punta**, no solo el total. Ver  peak.
 */
export function rainWindows(hourly: HourlyPoint[], nowHour: string, hours = 24): RainWindow[] {
  const from = Math.max(0, hourly.findIndex((h) => h.time.slice(0, 13) === nowHour));
  const data = hourly.slice(from, from + hours);

  const wet = (h: HourlyPoint) => (h.precipitation ?? 0) >= 0.1 || (h.precipProbability ?? 0) >= 50;

  const runs: HourlyPoint[][] = [];
  let current: HourlyPoint[] = [];
  let gap = 0;
  for (const h of data) {
    if (wet(h)) {
      if (gap === 1 && runs.length && current.length === 0) current = runs.pop()!;
      current.push(h);
      gap = 0;
    } else if (current.length) {
      gap++;
      if (gap > 1) { runs.push(current); current = []; gap = 0; }
    }
  }
  if (current.length) runs.push(current);

  return runs.map((run) => {
    const total = Math.round(run.reduce((s2, h) => s2 + (h.precipitation ?? 0), 0) * 10) / 10;
    const peakHour = run.reduce((a, b) => ((b.precipitation ?? 0) > (a.precipitation ?? 0) ? b : a));
    const peakMm = Math.round((peakHour.precipitation ?? 0) * 10) / 10;

    return {
      from: run[0].time,
      to: run[run.length - 1].time,
      mm: total,
      prob: Math.max(...run.map((h) => h.precipProbability ?? 0)),
      hours: run.length,
      peak: { time: peakHour.time, mm: peakMm },
      intensity: rainIntensity(peakMm),
      // Concentrado si una sola hora se lleva la mitad del tramo y además cae lo
      // suficiente para notarlo. Sin el segundo requisito, 0,4 mm de 0,6 salían
      // como «el gruix cau a les sis», que es ridículo.
      concentrated: run.length > 1 && peakMm >= 2 && peakMm >= total * 0.5,
      thunder: run.some((h) => THUNDER_CODES.has(h.weatherCode ?? -1)),
    };
  });
}

/** Códigos WMO de tormenta. Cambian la respuesta, no solo el icono. */
const THUNDER_CODES = new Set([95, 96, 99]);

// ── Frases de hora ──────────────────────────────────────────────────────────

/**
 * Por qué llevan el día pegado.
 *
 * Todas las ventanas se buscan en las **próximas 24 horas contadas desde la hora
 * en curso**, así que a media tarde la mitad caen ya en el día siguiente. Sin el
 * día delante salían cosas como «de les 10 a les 14 h» a las tres de la tarde,
 * que el lector solo puede entender como un error.
 *
 * Nunca con minutos: la predicción horaria no distingue el minuto y escribir
 * «a les 17.00» sería fingir que sí.
 */
function dayPrefix(iso: string, today: string, lang: Lang = 'ca'): string {
  const day = iso.slice(0, 10);
  if (day === today) return '';
  if (lang === 'es') {
    // En castellano el día de la semana lleva artículo: «el jueves hacia las 8 h».
    const r = relativeDay(day, today, 'es');
    if (r === 'hoy') return '';
    return isWeekdayEs(r) ? `el ${r} ` : `${r} `;
  }
  const r = relativeDay(day, today);
  return r === 'avui' ? '' : `${r} `;
}

/** «cap a les 8 h» / «demà cap a les 8 h». El desplazamiento sirve para el final de un tramo. */
function atPhrase(iso: string, today: string, plus = 0, lang: Lang = 'ca'): string {
  const h = Number(iso.slice(11, 13)) + plus;
  // 23 h + 1 no son las 24: se dice medianoche, y sin prefijo de día porque
  // «demà a mitjanit» apuntaría a la noche siguiente.
  if (lang === 'es') {
    if (h >= 24) return 'hacia medianoche';
    return `${dayPrefix(iso, today, lang)}hacia ${theHour(h, true, lang)}`;
  }
  if (h >= 24) return 'cap a mitjanit';
  return `${dayPrefix(iso, today)}cap a ${theHour(h)}`;
}

/** «de les 15 a les 18 h» / «demà de les 10 a les 14 h». */
function rangePhrase(from: string, to: string, today: string, lang: Lang = 'ca'): string {
  const h0 = Number(from.slice(11, 13));
  const h1 = Number(to.slice(11, 13));
  if (lang === 'es') {
    // «de las 15 a las 18 h», «de la 1 a las 3 h», «mañana de las 10 a las 14 h».
    const p0 = dayPrefix(from, today, lang);
    const end = h1 + 1 >= 24 ? 'medianoche' : theHour(h1 + 1, true, lang);
    if (from.slice(0, 10) === to.slice(0, 10)) {
      return h0 === h1
        ? `${p0}hacia ${theHour(h0, true, lang)}`
        : `${p0}de ${theHour(h0, false, lang)} a ${end}`;
    }
    return `${p0}desde ${theHour(h0, true, lang)} hasta ${dayPrefix(to, today, lang)}a ${end}`;
  }
  const p0 = dayPrefix(from, today);
  // Un tram que acaba a les 23 h s'acaba a mitjanit, no «a les 24 h».
  const end = h1 + 1 >= 24 ? 'mitjanit' : theHour(h1 + 1);

  if (from.slice(0, 10) === to.slice(0, 10)) {
    return h0 === h1
      ? `${p0}cap a ${theHour(h0)}`
      : `${p0}de ${theHour(h0, false)} a ${end}`;
  }
  // Cruza la medianoche: hay que nombrar los dos días o no se entiende.
  return `${p0}des de ${theHour(h0)} fins ${dayPrefix(to, today)}a ${end}`;
}

/**
 * La frase de la lluvia.
 *
 * Cuatro formas distintas según lo que diga el perfil, porque los cuatro casos
 * son cuatro días diferentes y aplanarlos en una plantilla única es lo que hacía
 * que la frase no sirviera:
 *
 *  1. **Cuatro gotas.** Probabilidad apreciable y acumulado insignificante. Hay
 *     que decir que es poca cosa, o el lector se queda en casa por 0,3 mm.
 *  2. **Concentrada.** Una hora se lleva la mitad del tramo: se nombra esa hora y
 *     su intensidad, que es lo único que condiciona los planes.
 *  3. **Continua.** El tramo es plano: se dice cuánto dura y con qué intensidad.
 *  4. **Intermitente.** Varios tramos: se listan y se nombra el peor.
 */
/** Quan plou, sense dir com: «Pluja de les 16 a les 18 h», «Un ruixat cap a les 9 h». */
function rainWhen(windows: RainWindow[], today: string, lang: Lang = 'ca'): string {
  if (lang === 'es') {
    return windows.length === 1
      ? (windows[0].hours === 1
        ? `Un chubasco ${atPhrase(windows[0].from, today, 0, lang)}`
        : `Lluvia ${rangePhrase(windows[0].from, windows[0].to, today, lang)}`)
      : `Chubascos intermitentes, ${windows.map((w) => rangePhrase(w.from, w.to, today, lang)).join(' y ')}`;
  }
  return windows.length === 1
    ? (windows[0].hours === 1
      ? `Un ruixat ${atPhrase(windows[0].from, today)}`
      : `Pluja ${rangePhrase(windows[0].from, windows[0].to, today)}`)
    : `Ruixats intermitents, ${windows.map((w) => rangePhrase(w.from, w.to, today)).join(' i ')}`;
}

function rainTotal(windows: RainWindow[]): number {
  return Math.round(windows.reduce((s, w) => s + w.mm, 0) * 10) / 10;
}

/**
 * La frase de la lluvia en castellano. Los mismos cuatro casos y las mismas
 * reglas que la catalana de abajo —el adjetivo calla bajo un aviso, «no llega a
 * mojar el suelo» solo por debajo de 1 mm en total, la punta y no el total
 * decide si es llovizna—, escritos como los escribiría AEMET.
 */
function rainSentenceEs(
  windows: RainWindow[],
  today: string,
  warnings: RainWarning[],
): string | null {
  if (!windows.length) return null;
  const at = (iso: string, plus = 0) => atPhrase(iso, today, plus, 'es');
  const range = (w: RainWindow) => rangePhrase(w.from, w.to, today, 'es');
  const int = (w: RainWindow) => intensityName(w.intensity, 'es');
  const storm = (w: RainWindow) => (w.thunder ? ', con tormenta' : '');

  const over = windows.flatMap((w) => warningsOver(warnings, w.from, w.to));
  if (over.length) {
    const lead = strongest(over);
    const worst = windows.reduce((a, b) => (b.peak.mm > a.peak.mm ? b : a));
    const weak = worst.intensity === 'feble' || worst.intensity === 'moderada';
    const tail = `Hay ${warningPhrase(lead, 'es')} en la zona`;
    if (weak) {
      return `${rainWhen(windows, today, 'es')}${storm(worst)}: aquí el modelo prevé ${num(rainTotal(windows), 1)} mm. `
        + `${tail}, y en algunos puntos puede caer bastante más.`;
    }
    const plain = rainSentenceEs(windows, today, []);
    return plain ? `${plain} ${tail}.` : null;
  }

  if (windows.length === 1) {
    const w = windows[0];
    if (w.peak.mm < 0.5) {
      const what = w.thunder ? 'Llovizna y tormenta' : 'Llovizna';
      return w.mm < 1
        ? `${what} ${range(w)}, con un ${w.prob} % de probabilidad y ${num(w.mm, 1)} mm `
          + 'en total: no llega a mojar el suelo.'
        : `${what} ${range(w)}, con un ${w.prob} % de probabilidad: poca intensidad, `
          + `pero ${num(w.mm, 1)} mm en total, suficiente para mojar el suelo.`;
    }

    if (w.concentrated) {
      return `La lluvia empieza ${at(w.from)} y para ${at(w.to, 1)}, `
        + `pero lo más intenso llega ${at(w.peak.time)}: ${num(w.peak.mm, 1)} mm en una hora, `
        + `lluvia ${int(w)}${storm(w)}. En total, ${num(w.mm, 1)} mm.`;
    }

    if (w.hours === 1) {
      return `Un chubasco breve ${at(w.from)}, con ${num(w.mm, 1)} mm `
        + `de lluvia ${int(w)}${w.thunder ? ' y tormenta' : ''}.`;
    }

    return `Lluvia continua ${range(w)}: ${num(w.mm, 1)} mm `
      + `en ${w.hours} h, siempre ${int(w)}${storm(w)}.`;
  }

  const worst = windows.reduce((a, b) => (b.peak.mm > a.peak.mm ? b : a));
  const ranges = windows.map(range).join(' y ');
  return `Chubascos intermitentes, ${ranges}. El más fuerte, ${at(worst.peak.time)}: `
    + `${num(worst.peak.mm, 1)} mm en una hora, lluvia ${int(worst)}${storm(worst)}. `
    + `En total, ${num(rainTotal(windows), 1)} mm.`;
}

function rainSentence(
  windows: RainWindow[],
  today: string,
  warnings: RainWarning[] = [],
  lang: Lang = 'ca',
): string | null {
  if (lang === 'es') return rainSentenceEs(windows, today, warnings);
  if (!windows.length) return null;

  const storm = (w: RainWindow) => (w.thunder ? ', amb tempesta' : '');

  /*
   * Con aviso oficial encima, el modelo no pone el adjetivo.
   *
   * Un aviso de lluvia de AEMET en Catalunya empieza en 15-20 mm en una hora,
   * que en la escala de más arriba ya es «forta». Si el punto de rejilla dice
   * «feble» o «moderada» —o plugim, que «no arriba a mullar el terra»— la frase
   * contradice el aviso que el lector acaba de leer justo encima. Se dice lo que
   * da el modelo aquí, en milímetros, y que el aviso cubre esas horas.
   *
   * Si el propio modelo ya ve lluvia fuerte, no hay contradicción y la frase de
   * siempre vale: solo se le añade el aviso.
   */
  const over = windows.flatMap((w) => warningsOver(warnings, w.from, w.to));
  if (over.length) {
    const lead = strongest(over);
    const worst = windows.reduce((a, b) => (b.peak.mm > a.peak.mm ? b : a));
    const weak = worst.intensity === 'feble' || worst.intensity === 'moderada';
    const tail = `Hi ha ${warningPhrase(lead)} a la zona`;

    if (weak) {
      return `${rainWhen(windows, today)}${storm(worst)}: aquí el model en preveu ${num(rainTotal(windows), 1)} mm. `
        + `${tail}, i en alguns punts en pot caure molta més.`;
    }
    const plain = rainSentence(windows, today);
    return plain ? `${plain} ${tail}.` : null;
  }

  if (windows.length === 1) {
    const w = windows[0];

    /*
     * El umbral va en la **punta**, no en el total.
     *
     * Con el total, «0,6 mm repartits en tres hores» pasaba de largo y se
     * describía como «plou de forma contínua», que es exactamente lo contrario de
     * lo que pasa. Si ninguna hora del tramo llega a medio milímetro, la lluvia
     * no pasa de plugim por mucho que dure — y da igual que sean tres horas o
     * nueve.
     *
     * La frase decía «quatre gotes», que es de conversación y no de un servicio
     * meteorológico. Ahora dice qué pasa —plugim, y no llega a mojar el suelo—,
     * que es lo mismo y además es comprobable.
     *
     * **Pero solo si el total también es poco.** Ocho horas de 0,3 mm son 2,7 mm,
     * y eso moja el suelo aunque ninguna hora llegue a medio milímetro: la
     * ficha de Malgrat decía «2,7 mm en tot el tram: no arriba a mullar el
     * terra» el 29 de septiembre de 2026. El corte está en 1 mm, que es donde
     * la AEMET empieza a contar un día de lluvia apreciable.
     */
    if (w.peak.mm < 0.5) {
      return w.mm < 1
        ? `Plugim ${rangePhrase(w.from, w.to, today)}, amb un ${w.prob} % de `
          + `probabilitat i ${num(w.mm, 1)} mm en tot el tram: no arriba a mullar `
          + `el terra${storm(w)}.`
        : `Plugim ${rangePhrase(w.from, w.to, today)}, amb un ${w.prob} % de `
          + `probabilitat: poca intensitat, però ${num(w.mm, 1)} mm en tot el tram, `
          + `prou per mullar el terra${storm(w)}.`;
    }

    if (w.concentrated) {
      return `La pluja entra ${atPhrase(w.from, today)} i para ${atPhrase(w.to, today, 1)}, `
        + `però el gruix cau ${atPhrase(w.peak.time, today)}: ${num(w.peak.mm, 1)} mm en una hora, `
        + `pluja ${w.intensity}${storm(w)}. En total, ${num(w.mm, 1)} mm.`;
    }

    if (w.hours === 1) {
      return `Un ruixat curt ${atPhrase(w.from, today)}, ${num(w.mm, 1)} mm `
        + `de pluja ${w.intensity}${storm(w)}.`;
    }

    return `Plou de forma contínua ${rangePhrase(w.from, w.to, today)}: ${num(w.mm, 1)} mm `
      + `en ${w.hours} h, sempre ${w.intensity}${storm(w)}.`;
  }

  const worst = windows.reduce((a, b) => (b.peak.mm > a.peak.mm ? b : a));
  const total = Math.round(windows.reduce((s2, w) => s2 + w.mm, 0) * 10) / 10;
  const ranges = windows.map((w) => rangePhrase(w.from, w.to, today)).join(' i ');

  return `Ruixats intermitents, ${ranges}. El més fort ${atPhrase(worst.peak.time, today)}: `
    + `${num(worst.peak.mm, 1)} mm en una hora, pluja ${worst.intensity}${storm(worst)}. `
    + `En total, ${num(total, 1)} mm.`;
}

// ── Lo que hay que tener en cuenta ──────────────────────────────────────────

/**
 * Las advertencias del día, en prosa.
 *
 * La primera versión de esto era una rejilla de tarjetas de preguntas y
 * respuestas —«cal paraigua?», «es pot estendre la roba?»— y se descartó por dos
 * razones distintas:
 *
 *  1. **Media rejilla no informaba de nada.** «Es pot estendre la roba» no tiene
 *     umbral real: la respuesta es sí casi siempre, y tender a otra hora tampoco
 *     pasa nada. Y «millor moment per sortir» salía de una puntuación de
 *     comodidad con pesos inventados por nosotros, que es exactamente lo que este
 *     proyecto no hace: un número que nadie puede discutir porque no sale de
 *     ninguna parte.
 *  2. **Lo que sí informaba estaba duplicado.** El índice UV y la racha máxima ya
 *     salen en las tarjetas de franja, y allí además están situados en el tiempo.
 *
 * Lo que queda son solo las cosas con **umbral real y citable**, y van en prosa,
 * que es el idioma del resto del sitio. Casi todos los días esta lista está vacía
 * o tiene un elemento, y eso es lo correcto.
 */
export function dayNotes(hourly: HourlyPoint[], nowHour: string, today: string, lang: Lang = 'ca'): string[] {
  const from = Math.max(0, hourly.findIndex((h) => h.time.slice(0, 13) === nowHour));
  const next24 = hourly.slice(from, from + 24);
  if (next24.length < 6) return [];

  const notes: string[] = [];
  const es = lang === 'es';
  const atL = (iso: string) => atPhrase(iso, today, 0, lang);

  // ── Helada ── 0 °C es un umbral físico, no una opinión.
  const night = next24.filter((h) => {
    const hh = Number(h.time.slice(11, 13));
    return hh >= 20 || hh <= 9;
  });
  const nightTemps = night.map((h) => h.temperature).filter((v): v is number => v != null);
  if (nightTemps.length >= 4) {
    const min = Math.min(...nightTemps);
    const at = night.find((h) => h.temperature === min);
    const when = at ? ` ${atPhrase(at.time, today, 0, lang)}` : '';
    if (es) {
      if (min <= 0) {
        notes.push(`Habrá helada: la mínima bajará a ${num(min, 0)} °C${when}.`);
      } else if (min <= 3) {
        notes.push(`Noche fría, ${num(min, 0)} °C${when}; en las hondonadas y las zonas `
          + 'resguardadas puede helar.');
      }
    } else if (min <= 0) {
      notes.push(`Glaçarà: la mínima baixa a ${num(min, 0)} °C${when}.`);
    } else if (min <= 3) {
      notes.push(`Nit freda, ${num(min, 0)} °C${when}; als fondals i les zones `
        + 'arrecerades pot glaçar.');
    }
  }

  // ── Ultravioleta ── el 6 es el límite de la banda «alt» de l'OMS, no nuestro.
  const uvRun = longestRun(next24, (h) => (h.uvIndex ?? 0) >= 6);
  if (uvRun.length) {
    const uvMax = Math.max(...uvRun.map((h) => h.uvIndex ?? 0));
    if (es) {
      notes.push(`El índice UV llega a ${uvMax} ${rangePhrase(uvRun[0].time, uvRun[uvRun.length - 1].time, today, lang)}, `
        + `nivel ${uvMax >= 8 ? 'muy alto' : 'alto'} según la escala de la OMS.`);
    } else notes.push(`L'índex UV arriba a ${uvMax} ${rangePhrase(uvRun[0].time, uvRun[uvRun.length - 1].time, today)}, `
      + `dins la banda ${uvMax >= 8 ? 'molt alta' : 'alta'} de l’OMS.`);
  }

  // ── Viento ── 62 km/h es el inicio de la fuerza 8 de Beaufort: «vent dur».
  const gustHour = next24.reduce<HourlyPoint | null>(
    (a, b) => ((b.windGust ?? 0) > (a?.windGust ?? 0) ? b : a), null,
  );
  if (gustHour?.windGust != null && msToKmh(gustHour.windGust) >= 62) {
    const kmh = msToKmh(gustHour.windGust);
    if (es) {
      notes.push(`Rachas de hasta ${kmh.toFixed(0)} km/h ${atL(gustHour.time)}, `
        + `${kmh >= 89 ? 'fuerza 10 de Beaufort' : 'fuerza 8 de Beaufort'}.`);
    } else notes.push(`Ratxes de fins a ${kmh.toFixed(0)} km/h ${atPhrase(gustHour.time, today)}, `
      + `${kmh >= 89 ? 'força 10 de Beaufort' : 'força 8 de Beaufort'}.`);
  }

  /*
   * ── Sensación térmica ──
   *
   * No hay umbral que citar, así que se dice el hecho y la causa. Pero la causa
   * **hay que comprobarla**, no deducirla del signo: la sensación solo se separa
   * de la temperatura por dos mecanismos, y cada uno tiene su rango.
   *
   * El índice de calor solo aplica por encima de 27 °C y el enfriamiento eólico
   * por debajo de 10 °C — son los mismos límites que usa apparentTemperature() en
   * variables.ts, y fuera de ellos la sensación *es* la temperatura.
   *
   * Sin esta comprobación, un desajuste de los datos escribía «la humitat fa que
   * els 0 °C es notin com 14 °C», que es una frase imposible. Lo detectó el test
   * con un perfil sintético mal formado, que es exactamente para lo que sirve.
   */
  // Sense l'hora en curs: aquella ja la diu el titular, amb la temperatura
  // corregida amb les estacions. Esterri d'Àneu deia «8,4°» a dalt i, a sota,
  // «els 5 °C cap a les 20 h es notin com 1 °C» a les 20.36 h.
  const gaps = next24.slice(1)
    .map((h) => (h.apparent != null && h.temperature != null
      ? { h, gap: h.apparent - h.temperature, t: h.temperature } : null))
    .filter((x): x is { h: HourlyPoint; gap: number; t: number } => x != null)
    // Bochorno solo con calor; sensación de frío solo con frío o viento de verdad.
    .filter((x) => (x.gap > 0 ? x.t >= 25 : x.t <= 12 || msToKmh(x.h.windSpeed ?? 0) >= 20));

  if (gaps.length) {
    const worst = gaps.reduce((a, b) => (Math.abs(b.gap) > Math.abs(a.gap) ? b : a));
    if (Math.abs(worst.gap) >= 3 && es) {
      // «Por la humedad» y no «la humedad hace que»: es la causa, dicha delante.
      notes.push(`${worst.gap > 0 ? 'Por la humedad' : 'Por el viento'}, los ${num(worst.t, 0)} °C `
        + `previstos ${atL(worst.h.time)} se notarán como ${num(worst.h.apparent, 0)} °C.`);
    } else if (Math.abs(worst.gap) >= 3) {
      const cause = worst.gap > 0 ? 'La humitat' : 'El vent';
      notes.push(`${cause} fa que els ${num(worst.t, 0)} °C `
        + `${atPhrase(worst.h.time, today)} es notin com ${num(worst.h.apparent, 0)} °C.`);
    }
  }

  return notes;
}

/** La racha más larga que cumple una condición. */
function longestRun(data: HourlyPoint[], ok: (h: HourlyPoint) => boolean): HourlyPoint[] {
  let best: HourlyPoint[] = [];
  let cur: HourlyPoint[] = [];
  for (const h of data) {
    if (ok(h)) {
      cur.push(h);
      if (cur.length > best.length) best = cur;
    } else {
      cur = [];
    }
  }
  return best;
}

// ── El titular ──────────────────────────────────────────────────────────────

export interface Narrative {
  /** Frase de hoy: cielo, máxima y mínima. */
  today: string;
  /** El cambio que condiciona el día: la lluvia, el viento, la helada. */
  change: string | null;
  /** Tendencia de mañana. */
  tomorrow: string | null;
  /** Comparación con ayer, medida contra la misma estación. */
  vsYesterday: string | null;
  /** Hasta dónde coinciden los modelos, en palabras. */
  uncertainty: string | null;
  parts: DayPart[];
  /** Lo que hay que tener en cuenta, en prosa y solo con umbrales citables. */
  notes: string[];
  windows: RainWindow[];
  /**
   * Un aviso oficial de lluvia o tormenta cubre la hora en curso.
   *
   * Lo usa el titular del cielo para no escribir «Pluja feble» debajo de un
   * aviso: ver `unratedRainLabel()`.
   */
  rainWarnedNow: boolean;
  /** Los avisos de lluvia y tormenta con los que se ha escrito, para la tabla horaria. */
  rainWarnings: RainWarning[];
}

/**
 * Acuerdo entre modelos, dicho en catalán.
 *
 * La franja sombreada del meteograma es correcta y nadie sabe leerla. Lo que
 * hace falta saber es hasta qué día se puede confiar en el número, y eso es una
 * frase, no un área.
 *
 * El umbral de 2 °C de desviación media no es arbitrario: por debajo, la
 * diferencia entre modelos es menor que el error que ya introduce la corrección
 * por altitud, así que decir «coincideixen» es honesto.
 */
function uncertaintyPhrase(
  forecast: LocationForecast,
  today: string,
  lang: Lang = 'ca',
): string | null {
  if (forecast.nModels < 2) return null;

  /*
   * Se mira el resumen diario y no el detalle horario.
   *
   * El detalle horario solo llega a cinco días —ver `src/lib/shards.ts`— y
   * esta frase habla de los catorce. Mientras se sacaba de las horas, la
   * página afirmaba «els models coincideixen en tot l'horitzó» habiendo
   * mirado un tercio del horizonte, que es justo lo que no se puede decir.
   */
  const days = forecast.daily
    .filter((d): d is typeof d & { spread: number } => d.spread != null)
    .map((d) => ({ day: d.date, mean: d.spread }));
  if (days.length < 2) return null;

  const firstNoisy = days.find((d) => d.mean >= 2);
  if (lang === 'es') {
    const n = forecast.nModels;
    if (!firstNoisy) {
      return `Los ${n} modelos coinciden en todo el horizonte: la diferencia entre ellos se queda por debajo de 2 °C.`;
    }
    if (firstNoisy.day === days[0].day) {
      return `Los ${n} modelos ya no coinciden hoy: difieren ${num(firstNoisy.mean, 1)} °C de media. Conviene volver a consultarlo más tarde.`;
    }
    // Con catorce días de horizonte, «hasta el jueves» puede ser cualquiera de
    // dos jueves: lleva el número del día.
    const r = relativeDay(firstNoisy.day, today, 'es');
    const when = isWeekdayEs(r) ? `el ${dayName(firstNoisy.day, 'es')} ${Number(firstNoisy.day.slice(8, 10))}` : r;
    return `Los ${n} modelos coinciden hasta ${when}; a partir de ahí la diferencia sube a ${num(firstNoisy.mean, 1)} °C y la predicción debe leerse como una tendencia.`;
  }
  if (!firstNoisy) {
    return `Els ${forecast.nModels} models coincideixen en tot l'horitzó: el marge de desacord es queda per sota dels 2 °C.`;
  }
  if (firstNoisy.day === days[0].day) {
    return `Els ${forecast.nModels} models ja no coincideixen avui — hi ha ${num(firstNoisy.mean, 1)} °C de desacord de mitjana. Val la pena tornar-hi més tard.`;
  }
  const when = relativeDay(firstNoisy.day, today);
  return `Els ${forecast.nModels} models coincideixen fins ${when === 'demà' ? 'demà' : when}; a partir d'aquí el desacord puja a ${num(firstNoisy.mean, 1)} °C i la predicció s'ha de llegir com una tendència.`;
}

/**
 * La máxima que se espera hoy: la prevista, o la observada si ya la ha superado.
 *
 * Una máxima que **ya ha ocurrido** es un hecho y gana a una predicción. Sin
 * esto, la página decía «30 °C de màxima» a las cuatro de la tarde con el
 * termómetro marcando 31,8 — y en la frase siguiente, sacada de la observación,
 * aparecía el 31,8. Dos cifras contradictorias en dos líneas seguidas.
 */
function expectedMax(
  forecastMax: number | null,
  observedMax: number | null,
): { value: number | null; alreadyReached: boolean } {
  if (observedMax == null) return { value: forecastMax, alreadyReached: false };
  if (forecastMax == null) return { value: observedMax, alreadyReached: true };
  return observedMax > forecastMax + 0.4
    ? { value: observedMax, alreadyReached: true }
    : { value: forecastMax, alreadyReached: false };
}

/**
 * Cómo va el día comparado con ayer.
 *
 * Dos trampas, las dos reales:
 *
 *  · **Ayer no puede salir del histórico diario.** Ese dataset lleva dos días de
 *    retraso —comprobado—, así que la frase no aparecía nunca. Sale del mismo
 *    agregado semihorario que hoy, con la misma corrección de altitud, y así la
 *    resta compara lo mismo.
 *
 *  · **No se compara la máxima *hasta ahora* con la máxima *entera* de ayer.** A
 *    las ocho de la mañana eso daba «14 graus menys que ahir», que es cierto y
 *    no significa nada. Se compara la máxima esperada de hoy —previsión, o
 *    observación si ya la ha pasado— con la de ayer: dos máximas de día completo.
 */
function yesterdayPhrase(
  current: CurrentConditions | null,
  todayMax: number | null,
  lang: Lang = 'ca',
): string | null {
  if (!current) return null;

  const parts: string[] = [];

  if (lang === 'es') {
    if (todayMax != null && current.yesterdayMax != null) {
      const diff = Math.round((todayMax - current.yesterdayMax) * 10) / 10;
      const n = Math.abs(Math.round(diff));
      parts.push(Math.abs(diff) < 1
        ? `Una máxima prácticamente igual a la de ayer (${num(current.yesterdayMax, 1)} °C).`
        : `Una máxima ${n} ${n === 1 ? 'grado' : 'grados'} ${diff > 0 ? 'más alta' : 'más baja'} `
          + `que la de ayer, que llegó a ${num(current.yesterdayMax, 1)} °C.`);
    }
    if (current.todayMin != null) {
      parts.push(`Esta madrugada, la mínima ha sido de ${num(current.todayMin, 1)} °C.`);
    }
    return parts.length ? parts.join(' ') : null;
  }

  if (todayMax != null && current.yesterdayMax != null) {
    const diff = Math.round((todayMax - current.yesterdayMax) * 10) / 10;
    parts.push(Math.abs(diff) < 1
      ? `Una màxima pràcticament igual que la d'ahir (${num(current.yesterdayMax, 1)} °C).`
      : `Una màxima ${Math.abs(Math.round(diff))} ${Math.abs(Math.round(diff)) === 1 ? 'grau' : 'graus'} ${diff > 0 ? 'més alta' : 'més baixa'} `
        + `que la d'ahir, que va arribar als ${num(current.yesterdayMax, 1)} °C.`);
  }

  // La mínima de la madrugada ya es un hecho medido, no una previsión. Va en
  // frase aparte: unida con «i» a la de ayer, «que va arribar als 14,7 °C i la
  // mínima…» se leía como si la mínima también fuera de ayer.
  if (current.todayMin != null) {
    parts.push(`Aquesta matinada, la mínima ha estat de ${num(current.todayMin, 1)} °C.`);
  }

  return parts.length ? parts.join(' ') : null;
}

/**
 * El titular de la ficha.
 *
 * Va inmediatamente después del panel de condiciones actuales: el número grande
 * es el gancho y esta frase es la interpretación. Antes había un salto directo
 * del termómetro al meteograma, y ahí es donde se perdía la gente.
 *
 * `warnings` son los avisos oficiales de lluvia y tormenta de este lugar. Sin
 * ellos la frase describe el punto de rejilla como si no hubiera aviso, que es
 * lo que hacía: ver `rainSentence()`.
 */
export function narrativeFor(
  forecast: LocationForecast | null,
  current: CurrentConditions | null,
  nowHour: string,
  today: string,
  warnings: RainWarning[] = [],
  lang: Lang = 'ca',
): Narrative | null {
  if (!forecast || !forecast.daily.length) return null;

  /*
   * Avui es busca per la data, no per la posició. La sèrie comença les zero
   * hores del dia en què es va demanar, i entre la mitjanit i el refresc
   * següent el primer dia és ahir: llegint `daily[0]`, la frase d'avui deia la
   * màxima d'ahir i la de demà, la pluja d'avui. Si avui no hi és, no hi ha
   * frase.
   */
  const i0 = forecast.daily.findIndex((d) => d.date === today);
  if (i0 < 0) return null;
  const d0 = forecast.daily[i0];
  const d1 = forecast.daily[i0 + 1] ?? null;
  const windows = rainWindows(forecast.hourly, nowHour);
  const parts = dayParts(forecast.hourly, nowHour, today, undefined, lang);
  const es = lang === 'es';

  // Las 24 horas que miran las ventanas de lluvia, para los avisos que caen dentro.
  const from = Math.max(0, forecast.hourly.findIndex((h) => h.time.slice(0, 13) === nowHour));
  const horizon = forecast.hourly[Math.min(forecast.hourly.length - 1, from + 23)]?.time ?? nowHour;
  const warned24 = warningsOver(warnings, nowHour, horizon);
  const warnedToday = warningsOver(warnings, nowHour, `${today}T23`);

  // ── Frase 1: el día ──
  const sky = weatherCode(d0.weatherCode);
  const skyName = (warnedToday.length && unratedRainLabel(d0.weatherCode, lang)) || codeLong(sky, lang);
  const max = expectedMax(d0.tMax, current?.todayMax ?? null);
  // La mínima del día ya ha pasado casi siempre, así que si la medida es más
  // baja que la prevista, manda la medida.
  const minValue = current?.todayMin != null && d0.tMin != null
    ? Math.min(current.todayMin, d0.tMin)
    : current?.todayMin ?? d0.tMin;

  const bits: string[] = [];
  if (sky.code >= 0) bits.push(skyName.toLowerCase());
  if (es) {
    // «Hoy, cielo cubierto, máxima de 17 °C y mínima de 9 °C.»
    if (max.value != null) {
      bits.push(max.alreadyReached
        ? `ya se han alcanzado ${num(max.value, 1)} °C`
        : `máxima de ${num(max.value, 0)} °C`);
    }
    if (minValue != null && current?.todayMin == null) bits.push(`mínima de ${num(minValue, 0)} °C`);
  } else if (max.value != null) {
    bits.push(max.alreadyReached
      ? `ja s'han fet ${num(max.value, 1)} °C`
      : `${num(max.value, 0)} °C de màxima`);
  }
  // La mínima solo va aquí cuando no hay observación que la diga después: si la
  // frase siguiente ya la da medida y con un decimal, repetirla redondeada es
  // hacer dudar al lector de cuál de las dos es la buena.
  if (!es && minValue != null && current?.todayMin == null) bits.push(`${num(minValue, 0)} de mínima`);
  const todaySentence = es
    ? (bits.length
      ? `Hoy, ${bits.length > 1 ? `${bits.slice(0, -1).join(', ')} y ${bits[bits.length - 1]}` : bits[0]}.`
      : 'Hoy no hay datos suficientes para resumir el día.')
    : bits.length
      ? `Avui, ${bits.join(', ')}.`
      : 'Avui no hi ha prou dades per resumir el dia.';

  // ── Frase 2: lo que condiciona el día ──
  let change: string | null = rainSentence(windows, today, warnings, lang);
  /*
   * Un aviso que el modelo no ve aquí también se dice.
   *
   * La tarjeta del aviso va justo encima, y un «avui, cel serè» debajo se lee
   * como que una de las dos cosas se equivoca. No se equivoca ninguna: el aviso
   * es de la zona y la tormenta puede caer en el pueblo de al lado. Eso es lo
   * que hay que decir.
   */
  if (es) {
    // Los mismos dos casos que el catalán de abajo, con la misma explicación.
    if (!change && warned24.length) {
      const lead = strongest(warned24);
      change = `Hay ${warningPhrase(lead, lang)} en la zona ${rangePhrase(lead.from, lead.to, today, lang)}, `
        + 'aunque aquí el modelo no prevé lluvia.';
    } else if (change && warned24.length
      && !windows.some((w) => warningsOver(warned24, w.from, w.to).length)) {
      const lead = strongest(warned24);
      change = `Hay ${warningPhrase(lead, lang)} en la zona ${rangePhrase(lead.from, lead.to, today, lang)}, `
        + 'aunque aquí el modelo no prevé lluvia en esas horas. '
        + `${rainWhen(windows, today, lang)}: el modelo prevé ${num(rainTotal(windows), 1)} mm.`;
    }
  } else if (!change && warned24.length) {
    const lead = strongest(warned24);
    change = `Hi ha ${warningPhrase(lead)} a la zona ${rangePhrase(lead.from, lead.to, today)}, `
      + 'tot i que aquí el model no hi preveu pluja.';
  } else if (change && warned24.length
    && !windows.some((w) => warningsOver(warned24, w.from, w.to).length)) {
    /*
     * I si el model sí que veu pluja, però a unes altres hores.
     *
     * Amb un groc per pluja vigent fins a les 22 h, l'Albagés deia «Plugim
     * demà de les 16 a les 18 h […]: no arriba a mullar el terra» i res de
     * l'avís —el 29 de setembre de 2026—. Cada frase era certa i juntes deien
     * que avui no passa res. Primer l'avís, i la pluja del model després,
     * en mil·límetres i sense adjectiu: el mateix que quan hi coincideix.
     */
    const lead = strongest(warned24);
    change = `Hi ha ${warningPhrase(lead)} a la zona ${rangePhrase(lead.from, lead.to, today)}, `
      + 'tot i que aquí el model no hi preveu pluja en aquestes hores. '
      + `${rainWhen(windows, today)}: el model en preveu ${num(rainTotal(windows), 1)} mm.`;
  }
  if (!change && d0.snowLevel != null) {
    change = es
      ? `Nevará por encima de los ${d0.snowLevel} m.`
      : `Nevarà per damunt dels ${d0.snowLevel} m.`;
  } else if (!change && d0.gustMax != null && msToKmh(d0.gustMax) >= 62) {
    change = es
      ? `El viento marca el día: rachas de hasta ${msToKmh(d0.gustMax).toFixed(0)} km/h.`
      : `El que marca el dia és el vent: ratxes de fins a ${msToKmh(d0.gustMax).toFixed(0)} km/h.`;
  }

  // ── Frase 3: mañana ──
  let tomorrow: string | null = null;
  if (es && d1 && d0.tMax != null && d1.tMax != null) {
    // «Mañana, nuboso, con una máxima 3 grados más baja y 4,2 mm de lluvia.»
    // Las mismas dos salvedades que en catalán: con nieve no se dice «lluvia», y
    // un día despejado con probabilidad de lluvia no se llama despejado.
    const diff = Math.round(d1.tMax - d0.tMax);
    const n = Math.abs(diff);
    const skyT = weatherCode(d1.weatherCode);
    const grados = `${n} ${n === 1 ? 'grado' : 'grados'}`;
    const trend = diff <= -2
      ? `con una máxima ${grados} más baja`
      : diff >= 2 ? `con una máxima ${grados} más alta` : 'con una máxima parecida';
    const what = d1.snowfall > 0 || skyT.group === 'snow' ? 'precipitación' : 'lluvia';
    const rainT = d1.precipitation >= 1
      ? ` y ${num(d1.precipitation, 1)} mm de ${what}`
      : d1.precipProbability >= 40 ? ` y un ${d1.precipProbability} % de probabilidad de ${what}` : '';
    const clearButWet = skyT.group === 'clear' && d1.precipProbability >= 30;
    const skyBit = skyT.code >= 0 && !clearButWet ? `, ${codeLabel(skyT, lang).toLowerCase()}` : '';
    tomorrow = `Mañana${skyBit}, ${trend}${rainT}.`;
  } else if (d1 && d0.tMax != null && d1.tMax != null) {
    const diff = Math.round(d1.tMax - d0.tMax);
    const skyT = weatherCode(d1.weatherCode);
    const trend = diff <= -2
      ? `baixa ${Math.abs(diff)} graus`
      : diff >= 2 ? `puja ${diff} graus` : 'es manté';
    // Amb neu, «pluja» és fals; i «queda serè, amb un 48 % de probabilitat de
    // pluja» (Espot) es contradiu: el codi del dia és el de l'hora més
    // representativa, la probabilitat és la de qualsevol hora.
    const what = d1.snowfall > 0 || skyT.group === 'snow' ? 'precipitació' : 'pluja';
    const rainT = d1.precipitation >= 1
      ? `, amb ${num(d1.precipitation, 1)} mm`
      : d1.precipProbability >= 40 ? `, amb ${d1.precipProbability} % de probabilitat de ${what}` : '';
    const clearButWet = skyT.group === 'clear' && d1.precipProbability >= 30;
    tomorrow = `Demà ${trend}${skyT.code >= 0 && !clearButWet ? ` i queda ${skyT.ca.toLowerCase()}` : ''}${rainT}.`;
  }

  return {
    today: todaySentence,
    change,
    tomorrow,
    vsYesterday: yesterdayPhrase(current, max.value, lang),
    uncertainty: uncertaintyPhrase(forecast, today, lang),
    parts,
    notes: dayNotes(forecast.hourly, nowHour, today, lang),
    windows,
    rainWarnedNow: rainWarnedAt(warnings, nowHour),
    rainWarnings: warnings,
  };
}
