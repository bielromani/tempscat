import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { putObject, s3Config } from './s3.ts';
import {
  FRESHNESS_DIR, FRESHNESS_SOURCES, QUOTA_DIR, freshnessShard, quotaShard,
} from '../../src/lib/shards.ts';
import { fetchWithRetry } from './http.ts';
import { ROOT } from './paths.ts';
import { instantOf } from '../../src/lib/format.ts';

/**
 * Almacén de datos vivos (observación, predicción, avisos).
 *
 * Hoy escribe ficheros; cuando exista `DATABASE_URL` esta capa pasa a
 * PostgreSQL sin que los workers ni la aplicación se enteren. La frontera está
 * aquí a propósito: es lo que permite avanzar sin bloquearse esperando a
 * aprovisionar una base de datos.
 *
 * `data/cache/` no se versiona: son datos que caducan en minutos.
 */

export const CACHE = join(ROOT, 'data', 'cache');

/**
 * Quien pide, en las lecturas del almacén.
 *
 * El mismo motivo que en `src/lib/cache-store.ts`: el almacén va detrás de
 * Cloudflare, y una petición sin agente es lo que una protección contra bots
 * desafía primero. Un worker que no puede leer el contador de quota **se
 * planta**, así que ese 403 pararía la ingesta entera.
 */
const USER_AGENT = 'tempscat.cat/1.0 (+https://tempscat.cat)';

/**
 * Llegir del magatzem, amb reintents.
 *
 * Cada worker en fa quatre o cinc lectures en arrencar —els comptadors de
 * quota, la seva entrada de frescor, la instantània anterior— i n'hi ha que
 * corren cada deu minuts. Anaven amb un `fetch` nu, sense reintent ni temps
 * d'espera, així que **un sol tall de xarxa de GitHub Actions a R2 matava la
 * volta sencera**: «TypeError: fetch failed», que és un error de xarxa i no una
 * resposta. Mesurat del 25 al 27 de setembre de 2026: era el motiu de l'últim
 * ensopec de sis fonts a `/estat` i d'un bon tros dels correus de «Run failed».
 *
 * El 404 es torna com a resposta i no com a error: una font que encara no
 * existeix és l'estat normal del primer dia, i qui crida ha de poder-lo
 * distingir d'un magatzem que no respon. Tota la resta —xarxa, 5xx, 429— es
 * reintenta, i si al final no hi ha manera, **es llança igual que abans**: la
 * raó per llançar segueix sent la mateixa, només deixa de ser la primera
 * picada de mosquit.
 */
function readFromStore(url: string): Promise<Response> {
  return fetchWithRetry(url, {
    retries: 3,
    backoffMs: 1500,
    timeoutMs: 20_000,
    headers: { 'User-Agent': USER_AGENT },
    passStatus: [404],
  });
}

function ensure() {
  if (!existsSync(CACHE)) mkdirSync(CACHE, { recursive: true });
}

/**
 * Un nombre de snapshot puede llevar carpeta: `forecast/c01`.
 *
 * La predicción se escribe en 43 trozos, uno por comarca, y no tiene sentido
 * que cada worker que parta un fichero se invente su propio `mkdir`.
 */
function ensureFor(dest: string) {
  const dir = dirname(dest);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

export interface Snapshot<T> {
  /** Cuándo se ejecutó la ingesta. */
  fetchedAt: string;
  /** Marca del dato más reciente que contiene. No es lo mismo, y la diferencia
   *  es justo lo que hay que enseñar al usuario. */
  dataTs: string | null;
  source: string;
  data: T;
}

/**
 * Escritura atómica: primero a un temporal y luego `rename`. Si el proceso
 * muere a media escritura, el fichero anterior sigue intacto — un JSON truncado
 * rompería la web entera hasta la siguiente ejecución.
 *
 * **Escribe siempre en disco**, aunque haya almacén remoto. El fichero local es
 * lo que hace que desarrollar siga siendo instantáneo y sin red, y es la copia
 * que queda si la subida falla.
 */
export function writeSnapshot<T>(name: string, source: string, data: T, dataTs: string | null): Snapshot<T> {
  ensure();
  const snap: Snapshot<T> = { fetchedAt: new Date().toISOString(), dataTs, source, data };
  const dest = join(CACHE, `${name}.json`);
  ensureFor(dest);
  const tmp = `${dest}.tmp`;
  writeFileSync(tmp, JSON.stringify(snap), 'utf8');
  renameSync(tmp, dest);
  pending.add(`${name}.json`);
  return snap;
}

// ── Publicación al almacén de objetos ───────────────────────────────────────
//
// En producción no hay disco: la aplicación lee de un almacén de objetos, y
// esta es la otra mitad de esa frontera. La primera está en
// `src/lib/cache-store.ts`, y allí está escrito el porqué.
//
// La subida **no se hace fichero a fichero según se escriben**, sino al final,
// de una vez. Dos razones: un worker que muere a media ejecución no deja el
// almacén con la mitad de las comarcas actualizadas y la mitad no, y así la
// escritura en disco —que es lo que sostiene el desarrollo local— no depende de
// que haya red.

/** Ficheros escritos en esta ejecución, a la espera de publicarse. */
const pending = new Set<string>();

/** Marca un fichero suelto (una tesela de radar) para que se suba también. */
export function markForPublish(relativePath: string): void {
  pending.add(relativePath.split(sep).join('/'));
}

/**
 * Treu de la cua el que es va marcar i al final no s'ha de pujar.
 *
 * Per al worker que decideix **no publicar** després d'haver anat marcant
 * fitxers per el camí: les càmeres marquen cada imatge a mesura que la
 * reescalen, i si al final no n'hi ha prou, `cameres.json` no es reescriu. Sense
 * treure-les, `publish()` pujaria les imatges noves al costat de la fitxa vella
 * —una foto de les 14 h amb la data de les 12 a sota— i el missatge que diu
 * «no es publica» mentiria.
 */
export function unmarkForPublish(prefix: string): number {
  let n = 0;
  for (const p of pending) {
    if (p.startsWith(prefix)) { pending.delete(p); n++; }
  }
  return n;
}

/**
 * Sube al almacén todo lo escrito en esta ejecución.
 *
 * Sin las variables de R2 no hace nada y lo dice: es el caso normal cuando se
 * trabaja en local, y no debe parecer un error. Con la configuración a medias
 * sí lanza —ver `s3Config()`—, porque eso no es «no publicar», es «creer que
 * publicas».
 */
/**
 * El tipo del objeto, por su extensión.
 *
 * Antes era `.png ? 'image/png' : 'application/json'`, y el día que aparecieron
 * las teselas del mapa base en WebP se subieron **2.315 imágenes declaradas
 * como JSON**. No se veía: la route handler pone su propia cabecera al
 * servirlas. Pero `DATA_BASE_URL` es un extremo público y documentado, y quien
 * lea de ahí recibe lo que el objeto dice que es.
 *
 * Lo que no está en la tabla sigue siendo JSON, que es lo que publica todo lo
 * demás.
 */
const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json',
  '.bin': 'application/octet-stream',
};

function mimeOf(rel: string): string {
  const dot = rel.lastIndexOf('.');
  return (dot >= 0 ? MIME[rel.slice(dot).toLowerCase()] : undefined) ?? 'application/json';
}

/**
 * El contingut de cada entrada de frescor tal com és al magatzem, abans que
 * aquesta execució la toqui. `null` si encara no n'hi havia cap.
 *
 * Serveix per desfer-la quan la publicació falla: vegeu `publish()`.
 */
const lastPublished = new Map<string, string | null>();

/**
 * El que diu a la resta què hi ha: es puja l'últim, i només si tot l'altre ha
 * pujat. La frescor de cada font i els índexs (`forecast/index.json`,
 * `wind/index.json`, i `radar.json`, que diu quins marcs hi ha).
 */
function isLate(rel: string): boolean {
  return rel.startsWith(`${FRESHNESS_DIR}/`) || rel.endsWith('/index.json') || rel === 'radar.json';
}

/**
 * Puja tot el que hi ha a la cua, i **llança** si alguna cosa no ha pujat.
 *
 * ## Per què llança, i per què l'índex i la frescor van els últims
 *
 * Abans, un fitxer que no pujava després de tres intents era un `console.warn`
 * i la funció tornava bé. La frescor, que anava al mateix lot, sí que pujava:
 * `/estat` deia «actualitzat ara» d'una comarca que es quedava amb la
 * predicció de la volta anterior, i el run sortia en verd. És la mateixa
 * família que l'índex escrit abans dels trossos (vegeu `forecast/index.json` a
 * `AGENTS.md`): ningú no veu cap error i el que es publica és mig vell.
 *
 * Ara va en dues passades. Si la primera falla, la segona no es fa —l'índex
 * vell segueix apuntant a una volta sencera— i les entrades de frescor del
 * disc tornen a ser les del magatzem, perquè `reportFailure()` hi escrigui
 * l'error sobre l'èxit **anterior** i no sobre el que no s'ha arribat a
 * publicar.
 */
export async function publish(): Promise<{ uploaded: number; bytes: number; skipped: boolean }> {
  const cfg = s3Config();
  if (!cfg) {
    pending.clear();
    return { uploaded: 0, bytes: 0, skipped: true };
  }

  const files = [...pending];
  pending.clear();

  let uploaded = 0;
  let bytes = 0;
  const failed: string[] = [];

  // De ocho en ocho. Subir 44 trozos de predicción en serie tarda una eternidad
  // y hacerlo todos a la vez satura la conexión y empieza a dar tiempos de
  // espera justo en los ficheros más grandes.
  const BATCH = 8;
  const upload = async (list: string[]) => {
    for (let i = 0; i < list.length; i += BATCH) {
      await Promise.all(list.slice(i, i + BATCH).map(async (rel) => {
        const local = join(CACHE, rel);
        if (!existsSync(local)) return;
        const body = readFileSync(local);
        try {
          await withRetry(() => putObject(cfg, rel, body, {
            contentType: mimeOf(rel),
            // La aplicación ya memoriza por su cuenta y con su propio plazo. Que
            // el CDN se quede la copia más que eso solo añade un sitio donde el
            // dato envejece sin que nadie lo sepa.
            cacheSeconds: 60,
          }));
          uploaded++;
          bytes += body.byteLength;
          if (lastPublished.has(rel)) lastPublished.set(rel, body.toString('utf8'));
        } catch (err) {
          failed.push(`${rel}: ${String(err).slice(0, 120)}`);
        }
      }));
    }
  };

  await upload(files.filter((f) => !isLate(f)));
  const late = files.filter(isLate);
  const heldBack = failed.length > 0 && late.length > 0;
  if (!failed.length) {
    await upload(late);
  } else {
    for (const rel of late) {
      if (!rel.startsWith(`${FRESHNESS_DIR}/`) || !lastPublished.has(rel)) continue;
      const before = lastPublished.get(rel);
      const local = join(CACHE, rel);
      if (before == null) rmSync(local, { force: true });
      else writeFileSync(local, before, 'utf8');
    }
  }

  if (failed.length) {
    throw new Error(
      `${failed.length} ${failed.length === 1 ? "fitxer no s'ha" : "fitxers no s'han"} pogut publicar`
      + `${heldBack ? " (l'índex i la frescor no s'han tocat)" : ''}: `
      + failed.slice(0, 5).join(' · '),
    );
  }

  return { uploaded, bytes, skipped: false };
}

/**
 * Tres intentos, con una espera que crece.
 *
 * No es prudencia genérica: una vuelta de predicción sube 44 ficheros de hasta
 * un mega y basta con que uno se pierda para que una comarca entera se quede
 * con la predicción de la vuelta anterior — sin que nada dé error.
 */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await fn();
    } catch (err) {
      last = err;
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 750));
    }
  }
  throw last;
}

export function readSnapshot<T>(name: string): Snapshot<T> | null {
  const p = join(CACHE, `${name}.json`);
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, 'utf8')) as Snapshot<T>;
  } catch {
    return null;   // fichero corrupto: mejor volver a pedirlo que reventar
  }
}

/**
 * Lee un snapshot **de donde de verdad esté**: del almacén si lo hay, y si no
 * del disco.
 *
 * ## El día que esto faltó
 *
 * Un worker que fusiona con su estado anterior —la predicción, que conserva los
 * niveles que no toca; el histórico, que conserva las estaciones que fallaron—
 * usaba `readSnapshot()`, que lee **el disco local**. En una máquina que es
 * siempre la misma eso funciona. En un servidor de integración el disco arranca
 * vacío.
 *
 * Y entonces «no hay nada anterior» y «no lo he sabido encontrar» se convierten
 * en lo mismo, con el peor resultado posible: el worker de predicción refrescó
 * el nivel A, no encontró nada que conservar, y **publicó un almacén con 350
 * puntos de los 3.190**. Los niveles B y C desaparecieron de producción, y con
 * ellos la predicción de la mayoría de las 4.293 páginas. Ni un error: una
 * ejecución en verde.
 *
 * Por eso esta función **lanza** cuando no puede leer, en vez de devolver
 * `null`. Un 404 sí es `null` —esa fuente no existe todavía, que es un estado
 * legítimo el primer día— pero un fallo de red no puede parecerse a un almacén
 * vacío.
 */
export async function pullSnapshot<T>(name: string): Promise<Snapshot<T> | null> {
  const base = process.env.DATA_BASE_URL?.replace(/[/]$/, '');
  if (!base) return readSnapshot<T>(name);

  const res = await readFromStore(`${base}/${name}.json`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`no s'ha pogut llegir ${name} de l'emmagatzematge: HTTP ${res.status}`);
  return await res.json() as Snapshot<T>;
}

// ── Registro de frescura ────────────────────────────────────────────────────

export interface FreshnessEntry {
  source: string;
  lastSuccessAt: string;
  /** Marca del dato más reciente, no de la ejecución. */
  lastDataTs: string | null;
  /** A partir de cuántos minutos de retraso se considera obsoleto. */
  stalenessLimitMin: number;
  rows: number;
  apiCalls: number;
  /** L'error d'aquesta execució, si ha fallat. */
  error?: string;
  /**
   * L'últim error que va tenir aquesta font, **encara que després anés bé**.
   *
   * Sense això, un worker que falla una vegada i a la següent volta ja va bé es
   * queda sense rastre: l'entrada nova sobreescriu la de l'error i l'únic que
   * en queda és un correu de GitHub que diu «Run failed» i prou. Els registres
   * d'Actions demanen autenticació i caduquen, així que a la pràctica el motiu
   * es perd.
   *
   * Es conserva fins que la font torna a fallar, i llavors s'actualitza. No es
   * neteja mai en una execució correcta: «l'última vegada que això va petar,
   * i per què» és exactament el que es vol saber quan arriba el correu.
   */
  lastError?: string;
  lastErrorAt?: string;
  /**
   * Quan es va avisar per última vegada que aquesta font ha caducat, o sigui
   * l'última vegada que un run va sortir en vermell per ella. Serveix perquè
   * una caiguda llarga faci **un** correu i no un per volta: vegeu
   * `reportFailure()`.
   */
  alertedAt?: string;
  /**
   * Dies recents que la font no ha publicat, en ISO. Només la sèrie diària de
   * la XEMA ho mira: vegeu `networkGaps()` a `xema-history.ts`.
   */
  gaps?: string[];
  /**
   * Quan caduca la clau d'aquesta font, si en té una que caduqui.
   *
   * Es registra aquí perquè el panell públic ho pugui dir sense que la data
   * hagi d'estar també a l'entorn de l'aplicació: qui posa la clau posa la
   * data, i el worker la porta fins aquí. Qui avisa a temps és el workflow
   * `credencials.yml`; això només ho ensenya.
   */
  credentialExpiresAt?: string | null;
}

/**
 * Deja constancia de cada ejecución. Alimenta el panel de estado público.
 *
 * Enseñar abiertamente cuándo se actualizó cada fuente por última vez es una
 * ventaja competitiva, no una debilidad: las webs que esconden que su dato lleva
 * seis horas parado pierden al usuario en cuanto lo descubre una vez.
 */
export function recordFreshness(entry: FreshnessEntry): void {
  ensure();
  /*
   * Su propio fichero, no una entrada dentro de uno compartido.
   *
   * Con un solo `freshness.json` cada worker hacía leer-modificar-escribir
   * sobre el fichero entero, y dos que publiquen a la vez se borran el uno al
   * otro. Con el reloj nuevo los tres de alta frecuencia arrancan juntos, y
   * pasó en la primera vuelta. El porqué completo, en `src/lib/shards.ts`.
   */
  const name = `${freshnessShard(entry.source)}.json`;
  const dest = join(CACHE, name);
  ensureFor(dest);

  /*
   * L'últim error sobreviu a les execucions bones. Veure `lastError`.
   *
   * Es llegeix del disc, i **això només funciona perquè `syncState()` hi ha
   * deixat abans l'entrada anterior del magatzem**. Aquí hi havia escrit que
   * llegir del disc ja estava bé perquè «el pitjor que passa és perdre el
   * rastre d'un error vell» — i a GitHub Actions el disc arrenca **sempre**
   * buit, o sigui que no era el pitjor cas: era l'únic. El camp no va funcionar
   * mai fora d'un portàtil.
   *
   * Si algun dia un worker deixa de passar-li el seu nom a `syncState()`, això
   * torna a no fer res i no dona cap error.
   */
  let previous: FreshnessEntry | null = null;
  if (existsSync(dest)) {
    try { previous = JSON.parse(readFileSync(dest, 'utf8')) as FreshnessEntry; } catch { previous = null; }
  }
  if (!lastPublished.has(name)) lastPublished.set(name, existsSync(dest) ? readFileSync(dest, 'utf8') : null);

  /*
   * Una volta que falla no esborra l'última que va anar bé.
   *
   * `reportFailure` i els camins que decideixen no publicar passen
   * `lastSuccessAt: ''` i `lastDataTs: null`, perquè en aquella volta no n'hi ha
   * cap. Amb el `...entry` a seques, això **sobreescrivia** l'èxit anterior, i
   * `/estat` ensenyava la font com si no hagués funcionat mai —«— — error», que
   * és el que en sortia per a la XVPCA— quan la instantània d'abans seguia sent
   * bona i es continuava servint amb la seva data. Una font que no s'actualitza
   * ha de sortir **endarrerida**, que és el rètol que la fa posar-se vermella a
   * poc a poc; no desconeguda.
   */
  const failed = Boolean(entry.error);
  const stored: FreshnessEntry = {
    ...entry,
    lastSuccessAt: failed && !entry.lastSuccessAt ? (previous?.lastSuccessAt ?? '') : entry.lastSuccessAt,
    lastDataTs: failed && entry.lastDataTs == null ? (previous?.lastDataTs ?? null) : entry.lastDataTs,
    lastError: entry.error ?? previous?.lastError,
    lastErrorAt: entry.error ? new Date().toISOString() : previous?.lastErrorAt,
    alertedAt: entry.alertedAt ?? previous?.alertedAt,
    // Com la data: una volta que falla no sap si hi ha forats, i els d'abans segueixen sent-hi.
    gaps: failed && entry.gaps == null ? previous?.gaps : entry.gaps,
  };

  writeFileSync(dest, JSON.stringify(stored, null, 1), 'utf8');
  pending.add(name);
}

/**
 * Un worker que peta, **explicat on algú ho pugui veure**.
 *
 * `recordFreshness` escriu el motiu i el posa a la cua de publicació, però la
 * publicació només passava al camí bo: quan un worker moria, el motiu es
 * quedava al disc d'un contenidor que s'apaga i `/estat` seguia ensenyant
 * l'última execució correcta, envellint a poc a poc. L'única còpia del perquè
 * era el registre d'Actions, que demana un testimoni per llegir-lo i caduca.
 *
 * Va costar-ho: el 13 de setembre de 2026 la font de l'aire va deixar de
 * publicar, el worker va llançar cada matí i el que va arribar van ser correus
 * de «Run failed» sense cap motiu enlloc. Amb això, el motiu surt a `/estat`.
 *
 * La publicació no pot fer caure el procés: si el magatzem tampoc no respon,
 * el que importa segueix sent el codi de sortida i el missatge a la consola.
 */
export async function reportFailure(entry: FreshnessEntry, err: unknown): Promise<never> {
  recordFreshness({ ...entry, error: String(err).slice(0, 300) });
  try {
    await publish();
  } catch (pubErr) {
    console.error(`I el motiu no s'ha pogut publicar: ${String(pubErr).slice(0, 160)}`);
  }
  console.error(err);

  /*
   * ## Un correu quan la dada caduca, i no un per volta
   *
   * Un run en vermell és un correu de GitHub, i el 5 d'octubre de 2026 en van
   * arribar set en una tarda per coses que no eren del web: el portal de la
   * Generalitat tornant `HTTP 500` cinc cops seguits, i una incidència de
   * GitHub que no va donar màquina a cap feina. Deu minuts després tot anava
   * bé. L'usuari ho va dir clar: correu **només quan sigui important**.
   *
   * I important vol dir **que el que veu el lector ja és vell**. Mentre la
   * instantània anterior estigui dins del seu límit, el web segueix ensenyant
   * una dada bona amb la seva hora, i aquest error queda escrit a `/estat`
   * («últim ensopec») sense fer soroll. Quan la dada passa del límit
   * —`stalenessLimitMin`, el mateix que posa `/estat` en vermell, i comptat
   * igual, contra la data de la dada amb `instantOf`— el run surt en vermell.
   *
   * **Una sola vegada.** La caiguda de Vall de Núria del 4 d'octubre va fer
   * vint-i-nou correus, un per hora; passat el límit, aquesta regla sola
   * n'hauria fet vint-i-sis. Ara es desa `alertedAt` i es torna a avisar
   * només si entremig la font ha anat bé —és una caiguda nova— o si fa més de
   * 24 hores del primer avís —segueix caiguda, i val la pena recordar-ho—.
   *
   * Si no se sap de quan és l'última dada —un worker que no ha anat bé mai, o
   * que peta abans de `syncState()`—, vermell: no saber-ho és el cas perillós.
   */
  const stored = readFreshness()[entry.source];
  const lastTs = stored?.lastDataTs ?? stored?.lastSuccessAt ?? '';
  const ageMin = lastTs ? (Date.now() - instantOf(lastTs)) / 60_000 : Infinity;
  if (Number.isFinite(ageMin) && ageMin <= entry.stalenessLimitMin) {
    console.error(
      `
Fallada tolerada: la dada publicada té ${Math.round(ageMin)} min i el límit `
      + `d'aquesta font és de ${entry.stalenessLimitMin}. Queda escrit a /estat; `
      + 'el run no surt en vermell fins que la dada caduqui.',
    );
    process.exit(0);
  }

  const alerted = stored?.alertedAt ? Date.parse(stored.alertedAt) : NaN;
  const recoveredSince = stored?.lastSuccessAt && Number.isFinite(alerted)
    ? Date.parse(stored.lastSuccessAt) > alerted
    : true;
  const remind = Number.isFinite(alerted) && Date.now() - alerted > 24 * 3600_000;
  if (Number.isFinite(alerted) && !recoveredSince && !remind) {
    console.error(
      `
La dada fa ${Math.round(ageMin)} min que va caducar i ja es va avisar el `
      + `${stored!.alertedAt}. No es torna a avisar fins que la font torni o passin 24 hores.`,
    );
    process.exit(0);
  }

  recordFreshness({ ...entry, error: String(err).slice(0, 300), alertedAt: new Date().toISOString() });
  try {
    await publish();
  } catch {
    // Si no es pot desar l'avís, el pitjor que passa és un correu de més.
  }
  process.exit(1);
}

export function readFreshness(): Record<string, FreshnessEntry> {
  const all: Record<string, FreshnessEntry> = {};
  for (const source of FRESHNESS_SOURCES) {
    const p = join(CACHE, `${freshnessShard(source)}.json`);
    if (existsSync(p)) all[source] = JSON.parse(readFileSync(p, 'utf8')) as FreshnessEntry;
  }
  return all;
}

/**
 * Publica **solo** el contador, ahora mismo.
 *
 * `publish()` sube todo al final, y para casi todos los workers eso basta. Para
 * el de predicción no: dura cuarenta minutos y gasta miles de unidades, así que
 * si lo matan a media ejecución —un tiempo de espera del servidor de
 * integración, una cancelación— el gasto queda hecho en Open-Meteo y **sin
 * registrar en ninguna parte**.
 *
 * Comprobado en real: dos ejecuciones interrumpidas gastaron 760 unidades que
 * el almacén no llegó a saber nunca. La siguiente vuelta habría creído tener
 * más presupuesto del que tenía.
 *
 * Se llama después de cada lote. Es un PUT de 300 bytes.
 */
export async function publishQuota(): Promise<void> {
  const cfg = s3Config();
  if (!cfg) return;

  // Solo los contadores que esta ejecución haya tocado.
  const names = [...pending].filter((n) => n.startsWith(`${QUOTA_DIR}/`));
  for (const name of names) {
    const p = join(CACHE, name);
    if (!existsSync(p)) continue;
    try {
      await putObject(cfg, name, readFileSync(p), {
        contentType: 'application/json', cacheSeconds: 0,
      });
      pending.delete(name);
    } catch {
      // Que no puge el comptador no ha d'aturar la ingesta: al final de tot
      // `publish()` ho torna a intentar.
    }
  }
}

/**
 * En un servidor de integración, no poder publicar no es «no publicar».
 *
 * Localmente está bien: los workers escriben en `data/cache/` y ahi se quedan.
 * En GitHub Actions no hay disco que sobreviva a la ejecución, así que un
 * worker que no puede publicar **está tirando el trabajo a la basura** — y el
 * trabajo cuesta cuota de una API que se agota.
 *
 * Pasó el 2 de septiembre de 2026: un refresco del nivel C corrió sin las
 * variables de R2 puestas todavía, gastó su cuota de Open-Meteo, no publicó
 * nada y **acabó en verde**. Y lo mismo por el otro lado: sin `DATA_BASE_URL`,
 * `pullSnapshot()` se cae al disco vacío y «no hay nada anterior» se vuelve
 * indistinguible de «no lo he sabido leer», que es lo que un día dejó
 * producción con 350 puntos de 3.190.
 *
 * Así que aquí se comprueban las dos mitades, **antes** de gastar nada.
 */
function assertConfiguredForCI(): void {
  if (!process.env.CI) return;

  // Lanza por su cuenta si está a medias, que es el caso más traicionero.
  const write = s3Config();
  const missing = [
    !write && 'les variables R2_*',
    !process.env.DATA_BASE_URL && 'DATA_BASE_URL',
  ].filter(Boolean);

  if (missing.length) {
    throw new Error(
      `no es pot treballar en un servidor d'integració sense ${missing.join(' ni ')}: `
      + "el que s'escrigui no aniria enlloc i la quota gastada no es recupera",
    );
  }
}

/**
 * Se trae del almacén el estado que **tiene que sobrevivir entre ejecuciones**.
 *
 * Son dos ficheros y los dos tienen el mismo problema: `data/cache/` es un
 * disco, y en un servidor de integración cada ejecución arranca con un
 * contenedor limpio. Lo que se escribe fusionando con lo que ya había, sin
 * traerse antes lo que había, no fusiona nada: sustituye.
 *
 * ## El contador de cuota
 *
 * `QuotaGuard` lleva la cuenta en `quota.json`. Sin traerlo, el guardián cree
 * que no se ha gastado nada en todo el día — decorativo justo donde importa. El
 * síntoma no sería un error, sino un `429 Hourly API request limit exceeded` a
 * media tarde y media Catalunya sin predicción hasta el día siguiente.
 *
 * **Si no se puede leer, no se sigue.** Empezar con el contador a cero es la
 * manera de gastar la cuota de un mes en una tarde.
 *
 * ## El registro de frescura
 *
 * `freshness.json` guarda una entrada por fuente y lo alimenta la página
 * `/estat`. Se descubrió en producción: con los nueve workers ya corriendo
 * solos, `/estat` enseñaba **una sola fuente** — la del último que hubiera
 * pasado— porque cada uno publicaba un registro con su entrada y nada más.
 *
 * Que fallara justo esa página es lo peor que podía pasar: es la que existe
 * para decir la verdad sobre los datos.
 *
 * Aquí un fallo de lectura **no** detiene la ingesta: es un registro para
 * enseñar, no para decidir. Se avisa y se sigue.
 *
 * ## Sobre carreras
 *
 * Dos workers a la vez leen el mismo registro, cada uno añade su entrada y
 * publica. El último gana, y lo que se pierde es *la actualización* del otro,
 * no su entrada: la base ya las traía todas. Como mucho, una fuente se queda
 * una vuelta desactualizada en `/estat`, y se arregla sola.
 *
 * Hay que llamarlo **antes** de construir el guardián, porque su constructor
 * lee el fichero una sola vez.
 *
 * ## El contador puede llegar con un minuto de retraso, y da igual
 *
 * El almacén va detrás de un CDN que cachea un minuto largo — medido: hasta
 * unos tres, con `X-Vercel-Cache: HIT`. Un parámetro anticaché en la URL **no
 * lo esquiva**. No importa por cómo están repartidas las horas: las vueltas de
 * predicción, que son las únicas que gastan de verdad, van a hora y media unas
 * de otras.
 */
export async function syncState(source?: string): Promise<void> {
  assertConfiguredForCI();

  const base = process.env.DATA_BASE_URL?.replace(/[/]$/, '');
  if (!base) return;   // en local los ficheros ya están donde toca

  ensure();

  const bring = async (name: string) => {
    const res = await readFromStore(`${base}/${name}`);
    if (res.status === 404) return;   // primer día: aún no existe
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // Los contadores viven en `quota/`, y en un servidor de integración
    // `data/cache/` arranca vacío: sin esto, `writeFileSync` falla con ENOENT
    // sobre una carpeta que en la máquina de quien lo escribió ya existía.
    const dest = join(CACHE, name);
    ensureFor(dest);
    writeFileSync(dest, await res.text(), 'utf8');
  };

  /*
   * Los contadores, uno por fuente. Si uno no se puede leer **se lanza**: la
   * alternativa es empezar el día creyendo que no se ha gastado nada, y eso
   * acaba en un `429` a media tarde con media Catalunya sin predicción.
   */
  try {
    await Promise.all(Object.keys(DAILY_LIMITS).map((src) => bring(`${quotaShard(src)}.json`)));
  } catch (err) {
    throw new Error(`No s'ha pogut llegir el comptador de quota: ${err}`);
  }

  /*
   * I la **pròpia** entrada de frescor, que és la que fa sobreviure `lastError`.
   *
   * ## Per què torna a portar-se, i per què només la seva
   *
   * Es va deixar de portar el registre sencer perquè dos workers simultanis
   * s'esborraven l'entrada l'un a l'altre, i allò estava bé: cada un escriu
   * només la seva. Però `recordFreshness` llegeix l'entrada anterior **del
   * disc** per arrossegar-hi `lastError`, i a GitHub Actions el disc arrenca
   * buit. O sigui que aquell camp, que existeix justament perquè un error
   * sobrevisqui a la volta bona, **no ha funcionat mai on calia**: només al
   * portàtil de qui el va escriure.
   *
   * El que es veia des de fora és el que passa quan una font falla una vegada
   * de cada cent: arriba el correu de «Run failed», deu minuts després la volta
   * següent va bé i publica una entrada neta, i a `/estat` no queda res. L'única
   * còpia del motiu tornava a ser el registre d'Actions, que demana un
   * testimoni i caduca — exactament el que es va arreglar el 13 de setembre per
   * als workers que moren, i que seguia sense arreglar per als que es
   * recuperen.
   *
   * És una petició per volta de worker i no reintrodueix el problema de la
   * col·lisió, perquè cada un llegeix i escriu **el seu propi** tros. I si no es
   * pot llegir no es planta: perdre el rastre d'un error vell no val aturar una
   * ingesta.
   */
  if (source) {
    try {
      await bring(`${freshnessShard(source)}.json`);
    } catch (err) {
      console.warn(`No s'ha pogut llegir la frescor anterior de ${source}: ${err}`);
    }
  }
}

// ── Control de cuota ────────────────────────────────────────────────────────

interface Spend { at: number; units: number }

/**
 * El contador de **una** fuente. Un fichero por fuente, no uno compartido.
 *
 * Con un solo `quota.json`, dos workers que gastaran a la vez se borraban el
 * gasto el uno al otro — y esa pérdida va en la dirección mala: hace creer que
 * se ha gastado menos de lo gastado. La predicción va al 81 % del techo de
 * Open-Meteo, así que ese error se paga con un `429` a media tarde. El porqué
 * completo está en `src/lib/shards.ts`.
 */
interface SourceQuota {
  day: string;
  used: number;
  /** Gastos recientes con marca de tiempo, para el límite por hora. */
  recent: Spend[];
}

/**
 * Contador de consumo por fuente y día.
 *
 * Open-Meteo factura **ubicaciones**, no peticiones — verificado con un 429
 * real. Por eso `spend()` recibe unidades, no llamadas: contar peticiones daría
 * una sensación de holgura que no existe.
 */
export class QuotaGuard {
  private state: Record<string, SourceQuota>;
  private readonly today: string;
  private readonly limits: Record<string, number>;

  // Nota: nada de propiedades de parámetro (`constructor(private x)`) ni de
  // `enum` en este proyecto. Node 24 ejecuta TypeScript borrando tipos, sin
  // transformarlos, y esas dos construcciones generan código en tiempo de
  // ejecución, así que fallan al arrancar.
  constructor(limits: Record<string, number>) {
    this.limits = limits;
    ensure();
    this.today = new Date().toISOString().slice(0, 10);
    this.state = {};
    for (const source of Object.keys(limits)) {
      const p = join(CACHE, `${quotaShard(source)}.json`);
      const loaded: SourceQuota | null = existsSync(p)
        ? JSON.parse(readFileSync(p, 'utf8')) as SourceQuota
        : null;
      this.state[source] = loaded && loaded.day === this.today
        ? { day: loaded.day, used: loaded.used ?? 0, recent: loaded.recent ?? [] }
        : { day: this.today, used: 0, recent: [] };
    }
  }

  private of(source: string): SourceQuota {
    this.state[source] ??= { day: this.today, used: 0, recent: [] };
    return this.state[source];
  }

  used(source: string): number { return this.state[source]?.used ?? 0; }
  limit(source: string): number { return this.limits[source] ?? Infinity; }
  remaining(source: string): number { return this.limit(source) - this.used(source); }
  ratio(source: string): number { return this.used(source) / this.limit(source); }

  /** ¿Se puede gastar? Al 95 % se corta antes de que la fuente nos corte a nosotros. */
  canSpend(source: string, units: number): boolean {
    return (this.used(source) + units) / this.limit(source) < 0.95;
  }

  /** Por encima del 80 % conviene reducir modelos o frecuencia, no pararse. */
  isDegraded(source: string): boolean { return this.ratio(source) >= 0.8; }

  spend(source: string, units: number): void {
    const q = this.of(source);
    q.used += units;
    q.recent.push({ at: Date.now(), units });
    q.recent = this.prune(q.recent);

    // Solo el fichero de esta fuente. Es lo que hace que dos workers que
    // gasten a la vez no se borren el gasto el uno al otro.
    const name = `${quotaShard(source)}.json`;
    const dest = join(CACHE, name);
    ensureFor(dest);
    writeFileSync(dest, JSON.stringify(q), 'utf8');
    // El contador viaja con el resto. Ver `syncState()`: sin esto, cada
    // ejecución en un servidor de integración empezaría el día de cero.
    pending.add(name);
  }

  // ── Límite por hora ───────────────────────────────────────────────────────
  //
  // El límite diario no es el único, y descubrirlo cuesta caro: un refresco
  // completo del territorio con el conjunto rico gastó 5.396 unidades en 18
  // minutos y la API respondió `429 Hourly API request limit exceeded`. Los
  // lotes fallidos parecían cortes de red, y no lo eran.
  //
  // Con lotes de 200 puntos y 19 variables —380 unidades cada uno— a un lote
  // cada 21 segundos salen unas 65.000 unidades por hora, trece veces el techo.
  // El ritmo no puede ser un intervalo fijo: tiene que derivarse del coste.

  private prune(list: Spend[]): Spend[] {
    const cutoff = Date.now() - 3_600_000;
    return list.filter((s) => s.at > cutoff);
  }

  /** Unidades gastadas en los últimos 60 minutos. */
  usedThisHour(source: string): number {
    const list = this.prune(this.state[source]?.recent ?? []);
    return list.reduce((a, s) => a + s.units, 0);
  }

  /**
   * Milisegundos que hay que esperar para poder gastar `units` sin superar el
   * límite horario. Cero si cabe ahora mismo.
   */
  waitForHourly(source: string, units: number): number {
    const limit = HOURLY_LIMITS[source];
    if (!limit) return 0;

    const list = this.prune(this.state[source]?.recent ?? []).sort((a, b) => a.at - b.at);
    let inWindow = list.reduce((a, s) => a + s.units, 0);
    if (inWindow + units <= limit * 0.95) return 0;

    // Se espera a que caduquen los gastos más antiguos, uno a uno, hasta que
    // quepa lo que viene.
    for (const s of list) {
      inWindow -= s.units;
      if (inWindow + units <= limit * 0.95) {
        return Math.max(0, s.at + 3_600_000 - Date.now()) + 1_000;
      }
    }
    return 3_600_000;
  }

  report(): string {
    return Object.keys(this.limits)
      .map((s) => `${s}: ${this.used(s).toLocaleString('es-ES')}/${this.limit(s).toLocaleString('es-ES')} (${(this.ratio(s) * 100).toFixed(1)} %)`)
      .join(' · ');
  }
}

/**
 * Límites diarios. Los de Open-Meteo son los del tier gratuito y se cuentan en
 * ubicaciones consultadas, no en peticiones HTTP.
 */
export const DAILY_LIMITS: Record<string, number> = {
  'open-meteo': 10_000,
  /*
   * La API de calidad del aire de Open-Meteo tiene **contador propio**: no
   * comparte cuota con la de predicción, aunque comparta empresa y formato.
   *
   * Es lo que hace que el bloque de aire salga gratis en términos de riesgo. Si
   * compartiera contador no cabría: la predicción ya va al límite del techo
   * mensual, y añadir aire habría obligado a quitar modelos.
   *
   * Se contabiliza aparte a propósito. Meterlo en el mismo cubo daría una
   * lectura falsa en las dos direcciones: alarma cuando no la hay y holgura
   * donde no la hay tampoco.
   */
  'open-meteo-air': 10_000,
  /* El model marí, com el de l'aire, té el seu propi comptador. */
  'open-meteo-marine': 10_000,
  'aemet': 5_000,
  'socrata': 100_000,   // sin límite duro documentado; se vigila igual
  /*
   * RainViewer no publica límite y sirve teselas cacheadas por CDN. Se cuenta
   * igual: una fuente gratuita sin contador es la que más fácil se abusa por
   * accidente, y un bucle mal escrito no debe descubrirse en su registro.
   */
  'rainviewer': 20_000,
  /*
   * FGC no publica limite. Se cuenta cada peticion —el catalogo, la pagina de
   * cada panoramica y cada imagen—, que a 24 camaras y una vuelta por hora son
   * unas 1.200 al dia: la mitad del contador, y por tanto un bucle mal escrito
   * salta antes de que lo note nadie del otro lado.
   */
  'fgc': 2_500,
  /*
   * yr.no (MET Norway) no publica límit diari, només que cal identificar-se i
   * no passar de vint peticions per segon. Les comparacions en fan unes 140
   * per volta: una al dia la diària i vint-i-quatre l'horària, unes 3.500. El
   * sostre és per a un bucle mal escrit.
   */
  'yrno': 6_000,
  /*
   * El Meteocat compta per mes, i el pla gratuït en dona poques. Amb 140
   * municipis al dia, mireu-ne el límit el dia que arribi la clau.
   */
  'meteocat': 300,
  /*
   * OpenWeather (One Call 3.0, pla «by Call»): mil peticions de franc al dia, i
   * a partir d'aquí es paguen. Se'n fan unes 140. El sostre de l'API s'ha de
   * posar també al seu tauler, a 1.000, perquè un error aquí no costi diners.
   */
  'openweather': 900,
  /*
   * Google Weather API: 10.000 usos gratuïts al mes i a partir d'aquí es paguen.
   * Se'n fan unes 140 al dia, un cop (`google-verify.ts`). Al seu tauler hi ha
   * d'haver també un sostre diari, que és el que talla de debò.
   */
  'google': 300,
};

/**
 * Límites por hora. Open-Meteo tiene tres techos simultáneos —600/minuto,
 * 5.000/hora y 10.000/día— y además un tope mensual de 300.000, que a 30 días
 * sale a 9.677/día: más apretado que el diario.
 *
 * El que corta primero en un refresco masivo es el horario.
 */
export const HOURLY_LIMITS: Record<string, number> = {
  'open-meteo': 5_000,
  'open-meteo-air': 5_000,
  'open-meteo-marine': 5_000,
};

/** Tope mensual, el que de verdad limita el diseño a largo plazo. */
export const MONTHLY_LIMITS: Record<string, number> = {
  'open-meteo': 300_000,
  'open-meteo-air': 300_000,
  'open-meteo-marine': 300_000,
};
