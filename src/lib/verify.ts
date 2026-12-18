/**
 * L'encert de cada model: on viu i quina forma té.
 *
 * ## Per què això existeix abans de servir per a res
 *
 * Perquè la millora de qualitat més gran que li queda al projecte —deixar de
 * fer pesar igual tots els models i ponderar-los pel que encerten— **no es pot
 * fer el dia que es decideixi**: necessita dos mesos de comparacions ja
 * acumulades. Cada dia que no s'acumula res és un dia que aquella millora
 * s'endarrereix, així que el registre s'engega molt abans que la pàgina el
 * pugui fer servir.
 *
 * I la predicció **s'ha de desar abans de comparar-la**. El fitxer de predicció
 * es reescriu a cada refresc: demà ja no hi haurà manera de saber què deia
 * ahir. Per això hi ha dues meitats, i la primera no serveix de res tota sola:
 *
 *  · **la captura**, que desa el que cada model diu d'un dia que encara no ha
 *    passat, i
 *  · **la puntuació**, que quan aquell dia s'acaba el compara amb el que han
 *    mesurat les estacions.
 *
 * ## Contra què es compara
 *
 * Contra la XEMA, que és l'única veritat mesurada que tenim: la màxima, la
 * mínima i la pluja del dia a cada estació. No contra la nostra pròpia
 * predicció d'un altre dia, que seria un mirall.
 *
 * ## No importa res, com la resta de fitxers compartits
 *
 * El llegeixen el worker que l'escriu i la pàgina que l'ensenyarà, i les dues
 * bandes han d'entendre igual què és un dia d'antelació i què és un error. Amb
 * dues còpies, el dia que una canviï de criteri hi hauria dues respostes per a
 * la mateixa pregunta.
 */

export const VERIFY_DIR = 'verify';

/** El que s'ha desat d'un dia que encara no havia passat. */
export function pendingShard(targetDate: string): string {
  return `${VERIFY_DIR}/pendent/${targetDate}`;
}

/** El registre acumulat, que és el que sobreviu. */
export function scoresShard(): string {
  return `${VERIFY_DIR}/encert`;
}

/**
 * Dies d'antelació que es guarden.
 *
 * Eren tres fins al 9 de desembre de 2026, i n'eren tres perquè l'objectiu era
 * ponderar els models. Ara són set perquè la fitxa ensenya catorze dies i es
 * compara amb l'AEMET, yr.no i OpenWeather: sense desar el que deia a quatre,
 * cinc o set dies vista, no hi ha manera de saber si hi guanya o hi perd.
 *
 * Els models per separat només arriben fins on arriben les 120 hores de la
 * sèrie horària (un dia sencer ha de tenir 20 hores), així que de quatre dies
 * enllà només hi ha la fitxa —que surt del resum diari— i els rivals.
 */
export const LEADS = [1, 2, 3, 4, 5, 6, 7] as const;

/** Les tres coses que es comproven. Mesurables totes tres a la XEMA. */
export const VERIFY_VARS = ['tMax', 'tMin', 'precip'] as const;
export type VerifyVar = typeof VERIFY_VARS[number];

/** El que un model deia d'un dia, en un punt. */
export interface Predicted {
  tMax: number | null;
  tMin: number | null;
  precip: number | null;
  /**
   * La nit que porta a la mínima, segons el mateix model: la nuvolositat
   * mitjana (%) i el vent mitjà (m/s, com el desa la predicció) de les 21 h del
   * dia abans a les 8 h. Només es desa per saber si l'error de la mínima depèn
   * de la nit —una nit serena i encalmada es refreda molt més del que diu el
   * model—. Absent en fitxers d'abans del 18 de desembre de 2026, i als rivals.
   */
  night?: { cloud: number | null; wind: number | null };
}

export interface Pending {
  /** El dia sobre el qual es prediu, `AAAA-MM-DD`. */
  target: string;
  /** Per dies d'antelació: `1` és «desat ahir per a avui». */
  byLead: Record<string, {
    /** Quan es va desar. */
    issued: string;
    /** Per estació i model. */
    stations: Record<string, Record<string, Predicted>>;
  }>;
}

/**
 * Els sumatoris, no les mitjanes.
 *
 * Es desen `n`, la suma dels errors i la suma dels valors absoluts, i d'aquí
 * surten el biaix i l'error mitjà. Desant ja la mitjana no es podria seguir
 * acumulant sense tornar-la a ponderar, i el dia que algú ho fes malament el
 * número seguiria semblant una mitjana.
 */
export interface Tally {
  n: number;
  /** Suma de (previst − mesurat). El signe diu si el model va alt o baix. */
  sumError: number;
  /** Suma dels valors absoluts. Dividida per `n`, l'error mitjà absolut. */
  sumAbs: number;
}

export interface Scores {
  /**
   * Els dies ja puntuats, per data.
   *
   * **La llista i no un comptador.** Els sumatoris s'acumulen, així que un dia
   * que entri dues vegades —un `workflow_dispatch` a mà damunt de l'horari, o
   * una prova— infla `n` i pesa el doble que els altres dins de la mitjana.
   * No donaria cap error: donaria un error mitjà calculat sobre el doble de
   * comparacions de les que hi ha hagut. Va passar la primera tarda: set dies
   * comptats sobre quatre de calendari.
   *
   * Amb la llista, la comprovació és una pertinença i el nombre de dies és la
   * seva mida: no hi ha cap manera d'incrementar-lo sense dir quin dia és.
   */
  scored: string[];
  /** `model → variable → antelació → sumatori`. */
  models: Record<string, Partial<Record<VerifyVar, Record<string, Tally>>>>;
  /**
   * La fitxa contra cada rival, **només on hi ha tots dos**.
   *
   * `rival → variable → antelació → { ours, theirs }`. No es pot treure de
   * `models.tempscat` i `models.aemet`: cada rival falla uns dies i uns pobles
   * diferents —l'AEMET pel seu límit de peticions, yr.no o el Meteocat pel
   * seu compte— i dues mitjanes sobre conjunts diferents no es poden posar
   * de costat. Aquí cada comparació entra a les dues bandes alhora o a cap.
   */
  duels?: Record<string, Partial<Record<VerifyVar, Record<string, { ours: Tally; theirs: Tally }>>>>;
}

/** Un registre buit, que és per on es comença. */
export function emptyScores(): Scores {
  return { scored: [], models: {}, duels: {} };
}

/**
 * Els que publiquen una predicció per a un lloc concret i que es pot desar el
 * mateix dia. La clau és la que porten a `Pending` i a `Scores.duels`.
 * Apple (WeatherKit) i Tomorrow.io no hi són perquè les seves condicions
 * prohibeixen desar-ne les dades o fer-ne comparatives; Google, perquè només
 * deixa desar trenta dies la predicció del dia en curs, i es compara a part i
 * en privat (`google-verify.ts`). El Meteocat tampoc: el seu pla prohibeix
 * difondre el que retorna i això es desa en públic (`meteocat-verify.ts`).
 */
export const RIVALS = {
  aemet: 'AEMET',
  yrno: 'yr.no (MET Norway)',
  openweather: 'OpenWeather',
} as const;
export type Rival = keyof typeof RIVALS;

/** La clau de la predicció d'aquest web, la de la fitxa, dins de `Pending`. */
export const OURS = 'tempscat';

/** L'error mitjà absolut, o null si encara no hi ha res. */
export function mae(t: Tally | undefined): number | null {
  return t && t.n > 0 ? t.sumAbs / t.n : null;
}

/** El biaix: positiu vol dir que el model diu més del que es mesura. */
export function bias(t: Tally | undefined): number | null {
  return t && t.n > 0 ? t.sumError / t.n : null;
}

/**
 * Dies puntuats a partir dels quals la comparació es pot ensenyar.
 *
 * Amb una setmana, el que es mesura és el temps que ha fet aquella setmana i
 * no l'encert d'un model: un episodi convectiu castiga els models que hi
 * afinen igual que els que no. Seixanta dies és el que hi ha escrit al full de
 * ruta i el que separa una xifra d'una anècdota.
 */
export const MIN_DAYS = 60;

// ── La fitxa contra els altres, els últims trenta dies ────────────────────

/** El que ensenya `/dades/encert`: la màxima i la mínima, per antelació. */
export function rivalsShard(): string {
  return `${VERIFY_DIR}/rivals`;
}

/** Una font amb menys d'aquesta part dels dies no es compara encara. */
const RIVAL_MIN_SHARE = 0.8;
/** A quants graus es dona per encertada, per a qui no llegeix errors mitjans. */
export const CLOSE_C = 2;

export interface WindowTally { sumAbs: number; sumError: number; close: number }

export interface RivalsWindow {
  from: string;
  to: string;
  /** Les fonts comparades, sense aquest web. */
  rivals: Rival[];
  /** Estacions que hi tenen alguna comparació. */
  stations: number;
  /** Variable → antelació → les comparacions, les mateixes per a tothom. */
  vars: Record<'tMax' | 'tMin', Record<string, { n: number; days: number; by: Record<string, WindowTally> }>>;
}

/**
 * La comparació d'una finestra de dies, feta de zero cada vegada.
 *
 * `Scores.duels` acumula des del primer dia, i barreja els mètodes que la
 * fitxa ha anat tenint. Aquí la finestra és mòbil i no es tria: els últims
 * trenta dies, siguin bons o dolents. I **cada cas compta per a totes les
 * fonts o per a cap**: així la xifra de la fitxa és una sola i es pot posar al
 * costat de les altres. Una font que encara no té prou dies no hi entra, en
 * comptes de retallar els de les altres.
 */
export function rivalsWindow(
  days: ReadonlyArray<{ day: string; pending: Pending }>,
  truth: (codi: string, day: string) => { tMax?: number | null; tMin?: number | null } | undefined,
): RivalsWindow | null {
  if (!days.length) return null;
  const has = (r: string) => days.filter(({ pending }) =>
    Object.values(pending.byLead['1']?.stations ?? {}).some((m) => m[r] && m[OURS])).length;
  const oursDays = has(OURS);
  const rivals = (Object.keys(RIVALS) as Rival[]).filter((r) => oursDays > 0 && has(r) >= oursDays * RIVAL_MIN_SHARE);
  if (!rivals.length) return null;

  const all = [OURS, ...rivals];
  const vars: RivalsWindow['vars'] = { tMax: {}, tMin: {} };
  const stations = new Set<string>();
  const used = new Set<string>();
  for (const { day, pending } of days) {
    for (const [lead, entry] of Object.entries(pending.byLead)) {
      for (const v of ['tMax', 'tMin'] as const) {
        let any = false;
        for (const [codi, byModel] of Object.entries(entry.stations)) {
          const got = truth(codi, day)?.[v];
          if (got == null || all.some((s) => byModel[s]?.[v] == null)) continue;
          const cell = (vars[v][lead] ??= {
            n: 0, days: 0, by: Object.fromEntries(all.map((s) => [s, { sumAbs: 0, sumError: 0, close: 0 }])),
          });
          cell.n++;
          for (const s of all) {
            const err = byModel[s][v]! - got;
            cell.by[s].sumAbs += Math.abs(err);
            cell.by[s].sumError += err;
            if (Math.abs(err) <= CLOSE_C) cell.by[s].close++;
          }
          stations.add(codi);
          any = true;
        }
        if (any) { vars[v][lead].days++; used.add(day); }
      }
    }
  }
  const sorted = [...used].sort();
  return sorted.length ? { from: sorted[0], to: sorted.at(-1)!, rivals, stations: stations.size, vars } : null;
}

// ── Hora a hora, contra yr.no ─────────────────────────────────────────────

/**
 * El que s'ha desat d'un dia UTC, per a la comparació horària. Es parteix per
 * dia UTC perquè és com data la XEMA, que és contra qui es puntua; i l'ara i
 * les hores de demà van en trossos diferents perquè els escriuen dos workers
 * que podrien coincidir, i un esborraria el que acaba d'afegir l'altre.
 */
export function nowShard(utcDate: string): string {
  return `${VERIFY_DIR}/hora/${utcDate}-ara`;
}
export function aheadShard(utcDate: string): string {
  return `${VERIFY_DIR}/hora/${utcDate}-dema`;
}

/** El registre acumulat de la comparació horària. */
export function hourlyScoresShard(): string {
  return `${VERIFY_DIR}/hora-encert`;
}

/** El que deien la fitxa i yr.no d'un instant, a una estació. */
export interface HourPair { tempscat: number; yrno: number }

/**
 * La temperatura d'ara: el que ensenyava la fitxa del poble i el que deia
 * yr.no **en aquell mateix instant**. Instant ISO → estació → parella.
 */
export type NowCapture = Record<string, Record<string, HourPair>>;

/** Cada hora de demà, desada el dia abans. Hora UTC (`AAAA-MM-DDTHH`) → estació → parella. */
export type AheadCapture = Record<string, Record<string, HourPair>>;

export interface HourlyScores {
  /** Els dies UTC ja puntuats. La llista i no un comptador: vegeu `Scores.scored`. */
  scored: string[];
  now: { ours: Tally; theirs: Tally };
  ahead: { ours: Tally; theirs: Tally };
}

export function emptyHourlyScores(): HourlyScores {
  const pair = () => ({
    ours: { n: 0, sumError: 0, sumAbs: 0 },
    theirs: { n: 0, sumError: 0, sumAbs: 0 },
  });
  return { scored: [], now: pair(), ahead: pair() };
}
