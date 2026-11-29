/**
 * Els itineraris de senderisme senyalitzats de Catalunya, d'OpenStreetMap.
 *
 * ## Per què d'OSM i no d'un altre lloc
 *
 * Perquè és l'únic que hi ha amb llicència que es pugui fer servir. Wikiloc té
 * API només per a socis i el contingut és de cada usuari, sense llicència
 * oberta. La FEEC és qui senyalitza la xarxa de debò —els GR i els PR-C— però no
 * publica les dades. I a OSM la xarxa hi és, mapada i amb el `ref` oficial:
 * mesurat el 3 de setembre de 2026, **1.663 relacions de ruta a peu** a
 * Catalunya.
 *
 * ## De 1.663 se'n publiquen 683
 *
 * Es filtra per `network`: es queden `nwn` —els de gran recorregut, els GR— i
 * `rwn` —els de petit recorregut, els PR-C—, que són els que porten marques de
 * pintura i codi oficial. Els de xarxa local són itineraris municipals de pocs
 * quilòmetres amb noms com «Itineraris de salut»: ningú no els busca pel nom, i
 * publicar-los faria repartir el pressupost de rastreig entre moltes més
 * adreces a canvi de res.
 *
 * Dels 722 que queden amb nom, en cauen 39 més pels dos filtres de sota: 324 de
 * gran recorregut i 359 de petit.
 *
 * ## La llicència **no és la nostra**
 *
 * OSM és **ODbL 1.0**, no CC-BY. Una pàgina que ensenya les dades és una «obra
 * derivada» i només demana atribució; però una base de dades derivada —el nostre
 * JSON públic, si hi posàvem això— hauria de ser ODbL i xocaria amb el CC-BY que
 * promet `/dades`. Per això els itineraris **es queden fora de l'API**.
 *
 * ## La distància es calcula, no es copia
 *
 * L'etiqueta `distance` la tecleja qui mapa i es nota: hi ha cinc rutes seguides
 * amb exactament «15.0 km». Es calcula de la geometria amb l'haversine i
 * l'etiqueta serveix per comparar: si es separen més d'un 25 %, es diu al
 * registre. La de la geometria és la que es publica.
 *
 * ## I la cota, del model d'elevació
 *
 * Al zoom 11 el píxel són 57 metres. Es mostreja cada 150 m de recorregut i
 * d'aquí surten la cota mínima i la màxima — que és el que després es creua amb
 * la cota de neu i amb la isoterma zero.
 *
 * **El desnivell acumulat no es calcula**: un model de 57 m es menja les
 * pujades i baixades curtes i el número sortiria curt sense que es vegi. Quan
 * l'etiqueta `ascent` hi és —200 dels 683— es publica com el que és, d'OSM.
 *
 * ## Els que només toquen Catalunya no compten
 *
 * El filtre d'àrea d'Overpass agafa qualsevol relació que **passi** pel
 * territori, i per tant entren etapes de la Haute Randonnée Pyrénéenne i la
 * volta a Andorra. Amb els punts de mostreig ja se sap quina part de
 * l'itinerari cau a dins: es demana **la meitat com a mínim**. Un itinerari que
 * només frega la frontera no és d'aquí i no ha de sortir com si ho fos.
 *
 * I un mínim de dos quilòmetres: per sota d'això no és un itinerari
 * senyalitzat, és un tram.
 *
 * ## Descàrrega en lots, perquè sencera no arriba
 *
 * Demanar la geometria de totes de cop són 53 MB i Overpass no els serveix
 * dins de cap temps raonable: mesurat, 280 segons i tallat a mitges. Va en lots
 * de vint-i-cinc relacions per identificador, cadascun desat a `data/raw/`, i
 * per tant es pot reprendre.
 *
 * ## La geometria va a part, un fitxer per itinerari
 *
 * `routes.json` és l'índex —nom, codi, quilòmetres, cotes, comarques— i el
 * llegeixen totes les pàgines. El traçat i el perfil només els llegeix la
 * fitxa d'aquell itinerari, i per això van a `data/build/routes/<slug>.json`:
 * és la regla de `shards.ts` aplicada aquí. Junts, el fitxer de l'índex
 * passaria de 330 kB a uns quants megues i cada pàgina se'ls baixaria tots per
 * ensenyar-ne un.
 *
 * Sortida: data/build/routes.json + data/build/routes/<slug>.json.
 * **Es versionen** tots dos, com la resta de `data/build/`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fetchWithRetry, sleep } from './lib/http.ts';
import { build, raw } from './lib/paths.ts';
import { slugify } from './lib/catalan.ts';
import { pointInRing, ringBbox } from './lib/geo.ts';
import { createDem, distanceM, DEM_ZOOM } from './lib/dem.ts';

const OVERPASS = 'https://overpass-api.de/api/interpreter';

/** Les xarxes que es publiquen: nacional (GR) i regional (PR-C). */
const NETWORKS = new Set(['nwn', 'rwn']);

/*
 * ── Els de xarxa local que sí que es publiquen ──────────────────────────────
 *
 * N'hi ha 616 amb nom i la majoria són passejades municipals que ningú no busca
 * pel nom. En surten tres colles: els **SL-C** homologats de cinc quilòmetres o
 * més, els camins numerats de la **Cerdanya** (`TC…`) i una llista triada a mà
 * d'excursions conegudes, amb el nom exacte d'OSM.
 *
 * El seu codi no fa mai eix: «SL-C 31» el comparteixen camins de pobles
 * diferents, que no són etapes de res.
 */
const LOCAL_MIN_M = 5_000;
const LOCAL_PICKED = new Set([
  'Del Monestir a Sant Jeroni', 'Volta a l\'Estany', 'Pic de Bacanère',
  "1 Fageda d'en Jordà - Volcà de Santa Margarida - Volcà del Croscat", "2 La Fageda d'en Jordà",
  'Camí Natural del Port de Vielha', 'Camí natural de Montfalcó al Congost de Mont-rebei',
  'Congost de Mont-rebei', 'La Pertusa-Congost de Mont-rebei', 'Carrerada de Sant Pere de Rodes',
  'Balcó de la Garrotxa', "L'Alta Garrotxa de Vayreda", 'Camí Ral de Vallfogona a Ripoll',
  "Del solell a l'obaga. Collserola", 'Els dos castells. De Sant Feliu al Papiol per Molins de Rei',
  'Camins de Verdaguer', 'Portbou-Querroig', 'Folgueroles - Casol de Puigcastellet - Pla de Savassona',
  'Folgueroles-Salt de la Minyona-Tavèrnoles', 'Vilanova de Sau-Rupit', 'Vilanova de Sau-Sant Romà de Sau',
  "Sant Julià de Vilatorta-Puig l'Agulla", "Oix-Grau d'Escales", 'Camí dels Carlins',
  'Núria-Queralbs per pastures i camins miners', "Mirador de la Vall d'en Bas i la Garrotxa",
  'Itinerari Forestal de Fontmartina', "L'empedrat de Morou (variant)", "L'empedrat de Morou",
  'El Balcó de Mieres', 'Mitja Marató Mare de Déu del Mont (MdM)', 'Itinerari megalític de Campmany',
  'Volta al Pantà de Santa Fe', 'Marxa dels dòlmens i ruta dels estanys',
  "Del Coll d'Estenalles a Mura", 'Estanys de la Pera', 'Pic del Moixeró', 'Camí de Rus',
  'Estany de Montcortès i Bosc Encantat', 'Camí de les Veus del Pamano',
  'Sant Serni del Grau-Santuari del Lord', 'Fageda de Carlac', 'Els 7 llacs de Colomèrs',
  'Antics camins de monjos', "L'altiplà de Collsacabra", 'Campdevànol-Ripoll pel camí ral',
  'Ruta de la Transllena', 'Congost del Mu', "Estany d'Ivars i Vila-sana", 'Pantà d\'Utxesa',
  'Via Romana del Capsacosta des del Pas dels Traginets', 'Camins de Pedra Tosca',
  'De la Torre de Fontaubella a Llaberia', 'Vilella Baixa-La Figuera-Cabacés. El vi i l\'oli del Bisbe',
  'Els Miralls de la Muntanya. Cornudella de Montsant', 'Romànic i natura a la Vall del Rigart',
  'De Llaés al Castell de Milany', "Trescant per la Serra de Puig d'Estela", "Pels veïnats de l'Alt Freser",
  'Beget i Rocabruna pels camins de contrabandistes', 'De Setcases a Vilallonga de Ter',
  "L'ànima de Montsant", 'la Morera de Montsant', 'Santa Pau, ruta dels gorgs', 'Volcà Racó i Parc Nou',
  'Vells camins de Batet', "D'Adri al Santuari de Rocacorba", 'Volcà de la Banya del Boc',
  'El Puig i l\'ermita de Sant Roc de la Barroca', 'Ribes de Freser-El Baell-Campelles',
  'Ogassa-Sant Martí Surroca', "L'Esquirol, Salts i Gorgues",
  'Sant Feliu de Pallerols-Sant Pere Sacosta-La Salut', 'Oix-Santa Bàrbara de Pruneres',
  'Cantonigrós-Aiats-Santuari de Cabrera', 'Vidrà-Puig de les Àligues', "Espinelves, volta a l'avetar",
  'Rupit-Cinglera Casadevall-Salt Sallent-Sant Joan Fàbregues',
  'Sant Feliu de Guixols-Pedralta-Sant Benet', 'Vulpellac-Clots de Sant Julià-Peratallada',
  'Setcases, volta al riu Carboner', 'La Vajol al Santuari i al Puig de les Salines',
  'Sant Quirze de Colera, per la cresta i les carenes',
  'Port de la Selva a Sant Pere de Rodes i Selva de Mar', "Volta pels boscos de Sant Joan de l'Erm",
  'Castellbò-Sendes-Solanell', 'Ars-Refugi Ras de Conques', 'Corb i Sant Honorat',
  "De les Cases de Posada a Busa pel Grau de l'Areny", "Vall d'Ora-Pla de Busa-Capolatell",
  'Port del Comte i Pedrò dels Quatre Batlles', 'Congost de Collegats', 'Colls de Sant Roc. Adons',
  'Borén-Àrreu', 'Volta al Pantà de Sant Ponç', 'Santuari de Lord pel Tossal de Vallonga',
  'Barranc del Bosc i Roca Regina', 'Morral de Pena-Roja. Tivissa', 'Ermita de Sant Blai. Tivissa',
  'Ruta de l’Avenc', 'Barcelona als peus - De Tore Baró al Tibidabo', "L'Obaga de Collserola",
  'Argentona-Castell de Burriac', "M1 - Itinerari El Collbaix", "M5 - Itinerari Els cingles del Llobregat",
  'Prullans - La Clota - Cova d\'Anes', 'Béixec - Estana - Pla de l\'Àliga',
  'Ruta de l’Estany a les coves de Serinyà', 'Ruta de la platja d’Espolla i Usall',
  'Comabona des del Coll de Bauma per la Pleta de Guilla', 'Vilasar de Dalt-Roca d\'en Toni',
  'Puigcerdà Camí del Segre ermita de Sant Marc', 'Penyafort-Castellet', 'Agricultura al Delta del Llobregat',
]);

function isLocalPick(t: OsmTags): boolean {
  return /^SL/.test(t.ref ?? '') || /^TC\d/.test(t.ref ?? '') || LOCAL_PICKED.has(t.name);
}

/** Relacions per lot de geometria. Amb vint-i-cinc cada resposta són uns 3 MB. */
const BATCH = 25;

/** Cada quants metres de recorregut es mira la cota. */
const SAMPLE_M = 150;

/** Per sota d'aquests metres no és un itinerari, és un tram. */
const MIN_LENGTH_M = 2_000;

/** Quina part de l'itinerari ha de caure dins de Catalunya per publicar-lo. */
const MIN_INSIDE = 0.5;

interface OsmTags { [k: string]: string }
interface OsmRelation { type: 'relation'; id: number; tags?: OsmTags }
interface OsmMember { type: string; ref: number; role: string; geometry?: Array<{ lat: number; lon: number }> }
interface OsmRelationGeom extends OsmRelation { members?: OsmMember[] }

export interface Route {
  /** L'identificador de la relació d'OSM. És la clau estable. */
  osmId: number;
  slug: string;
  name: string;
  /** El codi senyalitzat: «GR 1», «PR-C 123». Nul quan la relació no en porta. */
  ref: string | null;
  /** `nwn` els GR, `rwn` els PR-C. */
  network: string;
  /** Quilòmetres calculats de la geometria. */
  km: number;
  /** El que deia l'etiqueta, quan es separa prou per valer la pena dir-ho. */
  kmTagged: number | null;
  minM: number | null;
  maxM: number | null;
  /** Desnivell acumulat, **només si OSM el porta**. Mai calculat. */
  ascentM: number | null;
  /**
   * La pujada que surt de sumar el perfil. **No es publica com a desnivell**
   * —ve d'un model de 57 m—: només serveix per al temps a peu quan OSM no en
   * porta. Contra els 168 itineraris que sí que en porten, la mediana és 0,98.
   */
  upM: number | null;
  /** Circular segons OSM. Null quan no ho diu. */
  roundtrip: boolean | null;
  from: string | null;
  to: string | null;
  website: string | null;
  operator: string | null;
  /** Per on passa: codis de comarca, en l'ordre en què es travessen. */
  comarques: string[];
  /** Quina part dels punts de mostreig cau dins de Catalunya, de 0 a 1. */
  insideShare: number;
  /** On comença, per poder-hi posar la predicció. */
  start: { lat: number; lon: number };
  /** El municipi publicat més proper a l'inici. */
  nearest: { id: string; nom: string; path: string; distKm: number } | null;

  /*
   * L'eix, i el que en penja. El perquè de cada camp és a `src/lib/routes.ts`,
   * que és qui els llegeix; aquí només es calculen —vegeu `orderLegs`—.
   */
  axis?: string | null;
  leg?: number | null;
  legs?: number | null;
  linked?: boolean;
  variantOf?: string | null;
}

interface BuildLocation {
  id: string; level: string; nom: string; path: string;
  lat: number | null; lon: number | null; published: boolean;
}

async function overpass(query: string, cacheFile: string): Promise<{ elements: OsmRelationGeom[] }> {
  const dest = raw(cacheFile);
  if (existsSync(dest)) {
    return JSON.parse(readFileSync(dest, 'utf8')) as { elements: OsmRelationGeom[] };
  }

  const res = await fetchWithRetry(OVERPASS, {
    retries: 3,
    timeoutMs: 280_000,
    method: 'POST',
    body: new URLSearchParams({ data: query }).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  });
  const text = await res.text();

  let parsed: { elements: OsmRelationGeom[] };
  try {
    parsed = JSON.parse(text) as { elements: OsmRelationGeom[] };
  } catch {
    throw new Error(
      `Overpass no ha tornat JSON complet per a ${cacheFile} (${text.length} bytes). `
      + 'Si sempre passa amb el mateix lot, fes-lo més petit.',
    );
  }

  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, JSON.stringify(parsed), 'utf8');
  return parsed;
}

/**
 * L'adreça d'un itinerari: el codi i el nom, sense repetir-se.
 *
 * A OSM el `ref` de vegades **és** el nom —«Carros de Foc Plus» als dos camps—
 * i enganxar-los donava `carros-de-foc-plus-carros-de-foc-plus`. Si el codi ja
 * és dins del nom, el nom sol.
 */
function slugOf(ref: string | null, name: string): string {
  const fold = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!ref || fold(name).includes(fold(ref))) return slugify(name);
  return slugify(`${ref} ${name}`);
}

/**
 * ── Els eixos: quan un codi és més d'un itinerari ───────────────────────────
 *
 * A OSM un GR llarg no és una relació: són trenta-tres, una per etapa, i totes
 * amb el mateix `ref`. Fins ara cada una era una fitxa solta, i qui buscava
 * «GR 92» es trobava trenta-tres pàgines que no es coneixien entre elles: ni
 * quina va abans, ni quantes n'hi ha, ni quants quilòmetres fa el conjunt. Són
 * **209 dels 683 itineraris**, així que no és un cas de vora.
 *
 * L'ordre no se'l inventa ningú: les etapes porten `from` i `to`, i encadenar
 * el `to` d'una amb el `from` de la següent dona la seqüència de debò. Quatre
 * eixos —el GR 3 amb 51 etapes, el GR 99, el GR 270 i l'HRP— encadenen sencers.
 *
 * ## Els que no encadenen sencers no es descarten
 *
 * El GR 92 té dos inicis i dos finals: a OSM li falta l'enllaç entre dos trams
 * i la sèrie es parteix en dos. El GR 177 no té ni inici ni final, perquè és
 * **circular**. Exigint una sola cadena, set dels onze eixos es quedarien sense
 * ordre i les seves etapes tornarien a ser una llista alfabètica — que és
 * exactament el que hi havia.
 *
 * Es recorre cada tros per separat i es posen un darrere l'altre. Dins d'un
 * tros l'ordre és el de caminar; entre trossos, l'ordre és arbitrari i la
 * fitxa no promet el contrari: `linked` diu, etapa a etapa, si la següent
 * comença on acaba aquesta. Sense això, un salt entre trossos es llegiria com
 * una etapa que continua i no continua.
 *
 * ## Les variants
 *
 * `GR 11.18` penja de `GR 11`, i això sí que és una regla del codi i no de la
 * geometria: al senyalitzar-les, el número de després del punt vol dir
 * «variant d'aquell». Només s'enllacen si la mare **existeix** al nostre
 * índex; si no, el codi és una referència a una cosa que no tenim i val més no
 * dir res. N'hi ha 67 amb punt.
 */

/** `GR 11.18` → `GR 11`. Null si el codi no és el d'una variant. */
function parentRefOf(ref: string | null): string | null {
  if (!ref) return null;
  const m = ref.match(/^(.+?)\.\d+$/);
  return m ? m[1].trim() : null;
}

/**
 * Per comparar dos noms de lloc que ha teclejat gent diferent.
 *
 * Els extrems d'una etapa i de la següent són el mateix lloc escrit dos cops, i
 * prou sovint no s'escriuen igual. Al GR 92, l'etapa E16 acaba a **«Coll de la
 * Font de Cera»** i l'E17 surt de **«Coll de Font de Cera»**: el mateix coll amb
 * un article de diferència. Comparant les cadenes senceres, la sèrie es partia
 * en dos i el GR sortia començant per l'E17, a mig camí, en comptes de per
 * Portbou.
 *
 * Es comparen les **paraules que diuen alguna cosa**: fora els articles i les
 * preposicions, que en català van i venen dins d'un topònim. És la mateixa
 * decisió que ja va caldre al cercador —«cala fosca» ha de trobar Cala la
 * Fosca— i viu en dos llocs perquè aquí es fa en temps de construcció.
 */
const PLACE_STOP = new Set([
  'el', 'la', 'els', 'les', 'l', 'de', 'del', 'dels', 'd', 'sa', 'es', 'ses',
]);

function foldPlace(s: string | null): string {
  return (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w && !PLACE_STOP.has(w))
    .join(' ');
}

/**
 * Posa en ordre de caminar les etapes que comparteixen codi.
 *
 * Torna la llista sencera —cap etapa es perd— amb les que encadenen seguides.
 */
function orderLegs<T extends { osmId: number; name: string; from: string | null; to: string | null }>(
  list: T[],
): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, 'ca', { numeric: true });
  const chainable = list.filter((r) => r.from && r.to);
  const loose = list.filter((r) => !r.from || !r.to).sort(byName);
  if (chainable.length < 2) return [...list].sort(byName);

  const from = new Map<string, T[]>();
  const arrivals = new Set<string>();
  for (const r of chainable) {
    const k = foldPlace(r.from);
    if (!from.has(k)) from.set(k, []);
    from.get(k)!.push(r);
    arrivals.add(foldPlace(r.to));
  }
  for (const v of from.values()) v.sort(byName);

  const left = new Set(chainable.map((r) => r.osmId));
  const out: T[] = [];

  const walk = (start: string) => {
    let at = start;
    for (;;) {
      const next = (from.get(at) ?? []).find((r) => left.has(r.osmId));
      if (!next) return;
      left.delete(next.osmId);
      out.push(next);
      at = foldPlace(next.to);
    }
  };

  /*
   * Primer els trossos que tenen un principi de veritat: un lloc d'on surt una
   * etapa i on no n'arriba cap.
   *
   * I entre trossos, mana **el nom de la primera etapa** i no el del lloc.
   * Quan la sèrie es parteix, els noms solen portar el número —«Catalunya E01»,
   * «E02»…— i és l'única pista de quin tros va primer; ordenant pel topònim,
   * el GR 172 començava per la lletra que toqués.
   */
  const starts = [...from.keys()]
    .filter((k) => !arrivals.has(k))
    .sort((a, b) => {
      const fa = (from.get(a) ?? [])[0];
      const fb = (from.get(b) ?? [])[0];
      return (fa && fb) ? byName(fa, fb) : a.localeCompare(b);
    });
  for (const s of starts) walk(s);

  // I després el que quedi, que són els circulars: es comença per l'etapa amb
  // el nom més baix, que és arbitrari però estable entre construccions.
  while (left.size) {
    const next = chainable.filter((r) => left.has(r.osmId)).sort(byName)[0];
    walk(foldPlace(next.from));
    // Si el recorregut no l'ha agafada —pot passar si dos trossos surten del
    // mateix lloc— es posa ella sola i s'hi segueix.
    if (left.has(next.osmId)) { left.delete(next.osmId); out.push(next); }
  }

  return [...out, ...loose];
}

/** Els trossos de línia d'una relació, cada un amb els seus punts. */
function linesOf(rel: OsmRelationGeom): Array<Array<{ lat: number; lon: number }>> {
  return (rel.members ?? [])
    .filter((m) => m.type === 'way' && m.geometry && m.geometry.length > 1)
    .map((m) => m.geometry as Array<{ lat: number; lon: number }>);
}

/**
 * Els metres d'un itinerari, sumant tram a tram.
 *
 * Se sumen les longituds de cada via i no es prova de posar-les en ordre: per a
 * la longitud total dona el mateix, i endreçar les vies d'una relació que a
 * OSM pot venir partida, repetida o amb branques és una feina que aquí no
 * caldria per a res.
 */
function lengthM(lines: Array<Array<{ lat: number; lon: number }>>): number {
  let total = 0;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      total += distanceM(line[i - 1].lat, line[i - 1].lon, line[i].lat, line[i].lon);
    }
  }
  return total;
}

/**
 * Tolerància amb què es simplifica el traçat que es publica.
 *
 * Vint metres: a l'escala a la qual es dibuixa un itinerari sencer —vint-i-sis
 * quilòmetres en uns sis-cents píxels, o sigui uns quaranta metres per píxel—
 * no es veu, i estalvia la meitat llarga dels nodes d'OSM.
 */
const TRACE_TOL_M = 20;

/**
 * Quina part de la longitud ha d'entrar a la cadena per publicar-ne el perfil.
 *
 * Un perfil és l'altura contra la distància recorreguda. Si les vies no cusen
 * —relacions amb branques, amb forats o amb trams repetits— la distància no
 * vol dir res i el dibuix seria una serra inventada. Per sota d'això no n'hi
 * ha, i la fitxa ho diu.
 */
const PROFILE_MIN_COVERED = 0.95;

/** Un punt cada `SAMPLE_M` metres, per no demanar una cota per node. */
function samples(lines: Array<Array<{ lat: number; lon: number }>>): Array<{ lat: number; lon: number }> {
  const out: Array<{ lat: number; lon: number }> = [];
  let since = SAMPLE_M;

  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      if (i > 0) {
        since += distanceM(line[i - 1].lat, line[i - 1].lon, line[i].lat, line[i].lon);
      }
      if (since >= SAMPLE_M) {
        out.push(line[i]);
        since = 0;
      }
    }
  }
  return out;
}

/**
 * Les vies d'una relació, posades en fila.
 *
 * A OSM una relació d'itinerari és **un sac de vies sense ordre**: poden venir
 * girades, repetides, partides o amb branques. Per a la longitud total dona
 * igual —`lengthM()` només suma— però per a un perfil d'alçades no: un perfil
 * és l'altura contra la distància **recorreguda**, i sense ordre aquesta
 * distància no vol dir res.
 *
 * Es cusen pels extrems: es tria una via, es busca la que hi comença o hi
 * acaba, i s'hi enganxa girant-la si cal. El que queda fora de la cadena més
 * llarga no s'hi força.
 *
 * Torna la cadena i **quina part de la longitud total hi ha entrat**. Qui ho
 * cridi decideix: per sota d'un llindar, aquell itinerari no té perfil, i
 * val més no tenir-ne que tenir-ne un que salta d'un tros a l'altre.
 */
function stitch(lines: Array<Array<{ lat: number; lon: number }>>): {
  chain: Array<{ lat: number; lon: number }>;
  covered: number;
} {
  const total = lengthM(lines);
  if (!lines.length || total === 0) return { chain: [], covered: 0 };

  // Els extrems s'igualen amb una tolerància: OSM no repeteix el mateix node
  // entre dues vies sempre, i quatre decimals són uns onze metres.
  const key = (p: { lat: number; lon: number }) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;

  const pending = lines.map((l) => l.slice());
  const ends = pending.map((l) => [key(l[0]), key(l[l.length - 1])]);
  const used = new Set<number>();

  let best: Array<{ lat: number; lon: number }> = [];

  for (let seed = 0; seed < pending.length; seed++) {
    if (used.has(seed)) continue;

    const taken = new Set<number>([seed]);
    let chain = pending[seed].slice();
    let [head, tail] = ends[seed];

    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < pending.length; i++) {
        if (taken.has(i)) continue;
        const w = pending[i];
        const [a, b] = ends[i];

        if (tail === a) chain = chain.concat(w.slice(1));
        else if (tail === b) chain = chain.concat(w.slice(0, -1).reverse());
        else if (head === b) chain = w.slice(0, -1).concat(chain);
        else if (head === a) chain = w.slice(1).reverse().concat(chain);
        else continue;

        head = key(chain[0]);
        tail = key(chain[chain.length - 1]);
        taken.add(i);
        grew = true;
      }
    }

    if (lengthM([chain]) > lengthM([best])) {
      best = chain;
      for (const i of taken) used.add(i);
    }
  }

  return { chain: best, covered: total > 0 ? lengthM([best]) / total : 0 };
}

/**
 * Els que no cusen al primer intent: sense les vies que OSM marca com a accés o
 * alternativa —21 de les 99 de Carros de Foc pugen als refugis— i acceptant
 * talls curts entre vies, que són passos mal mapats i no un altre camí. Es prova
 * de més estricte a menys i fins a 300 m; més enllà, el tros seria inventat.
 *
 * Enganxa sempre la via més propera, i només val si hi entra el 95 % del camí.
 */
function sewLoose(rel: OsmRelationGeom): { chain: Array<{ lat: number; lon: number }>; covered: number; lines: Array<Array<{ lat: number; lon: number }>> } | null {
  const lines = (rel.members ?? [])
    .filter((m) => m.type === 'way' && m.geometry && m.geometry.length > 1
      && !/alternative|excursion|approach|connection|link/.test(m.role))
    .map((m) => m.geometry as Array<{ lat: number; lon: number }>);
  const total = lengthM(lines);
  // Un GR sencer són milers de vies i no se'n treu un sol fil: no val els minuts que costa.
  if (!total || lines.length > 400) return null;
  const d = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => distanceM(a.lat, a.lon, b.lat, b.lon);
  for (const gap of [12, 60, 150, 300]) {
    let best: Array<{ lat: number; lon: number }> = [];
    let bestLen = 0;
    // Amb vint-i-cinc llavors repartides n'hi ha prou: les altres cauen dins d'alguna cadena.
    for (let seed = 0; seed < lines.length; seed += Math.ceil(lines.length / 25)) {
      const taken = new Set([seed]);
      let chain = lines[seed].slice();
      let len = lengthM([chain]);
      for (;;) {
        const head = chain[0];
        const tail = chain[chain.length - 1];
        let m: { i: number; k: number; d: number } | null = null;
        for (let i = 0; i < lines.length; i++) {
          if (taken.has(i)) continue;
          const a = lines[i][0];
          const b = lines[i][lines[i].length - 1];
          [d(tail, a), d(tail, b), d(head, b), d(head, a)].forEach((x, k) => {
            if (x <= gap && (!m || x < m.d - 5)) m = { i, k, d: x };
          });
        }
        const hit = m as { i: number; k: number } | null;
        if (!hit) break;
        const w = lines[hit.i];
        if (hit.k === 0) chain = chain.concat(w);
        else if (hit.k === 1) chain = chain.concat(w.slice().reverse());
        else if (hit.k === 2) chain = w.concat(chain);
        else chain = w.slice().reverse().concat(chain);
        taken.add(hit.i);
        len += lengthM([w]);
      }
      if (len > bestLen) { bestLen = len; best = chain; }
    }
    if (bestLen / total >= PROFILE_MIN_COVERED) return { chain: best, covered: bestLen / total, lines };
  }
  return null;
}

/** Douglas-Peucker sobre metres, per no publicar cada node d'OSM. */
function simplify(
  line: Array<{ lat: number; lon: number }>, tolM: number,
): Array<{ lat: number; lon: number }> {
  if (line.length < 3) return line;

  /*
   * Es passa a un pla local en metres i s'hi fa la distància punt-recta.
   *
   * Barrejar graus i metres en la mateixa expressió és el camí curt a una
   * tolerància que no vol dir res: un grau de longitud a Catalunya són uns 82
   * km i un de latitud, 111. Amb l'origen a la primera parella i el cosinus de
   * la seva latitud, la deformació dins d'un itinerari és irrellevant.
   */
  const lat0 = (line[0].lat * Math.PI) / 180;
  const kx = 111_320 * Math.cos(lat0);
  const ky = 110_540;
  const X = (p: { lon: number }) => (p.lon - line[0].lon) * kx;
  const Y = (p: { lat: number }) => (p.lat - line[0].lat) * ky;

  const perp = (
    p: { lat: number; lon: number },
    a: { lat: number; lon: number },
    b: { lat: number; lon: number },
  ) => {
    const [px, py] = [X(p), Y(p)];
    const [ax, ay] = [X(a), Y(a)];
    const [bx, by] = [X(b), Y(b)];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len === 0) return Math.hypot(px - ax, py - ay);
    return Math.abs(dy * px - dx * py + bx * ay - by * ax) / len;
  };

  const keep = new Array<boolean>(line.length).fill(false);
  keep[0] = true;
  keep[line.length - 1] = true;

  const stack: Array<[number, number]> = [[0, line.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop() as [number, number];
    let far = -1;
    let maxD = tolM;
    for (let i = i0 + 1; i < i1; i++) {
      const d = perp(line[i], line[i0], line[i1]);
      if (d > maxD) { maxD = d; far = i; }
    }
    if (far > 0) {
      keep[far] = true;
      stack.push([i0, far], [far, i1]);
    }
  }
  return line.filter((_, i) => keep[i]);
}

async function main() {
  // ── 1. Les etiquetes de totes les rutes a peu ────────────────────────────
  const tagsQuery = `[out:json][timeout:200];
area["ISO3166-2"="ES-CT"]["admin_level"="4"]->.a;
relation(area.a)["route"~"^(hiking|foot)$"];
out tags;`;
  const all = await overpass(tagsQuery, 'osm-routes/tags.json');

  const wanted = all.elements.filter(
    (r) => r.tags?.name && r.tags.network && NETWORKS.has(r.tags.network),
  );
  console.log(`Rutes a peu a Catalunya: ${all.elements.length}`);
  console.log(`Senyalitzades amb nom (nwn + rwn): ${wanted.length}\n`);

  // ── 2. La geometria, en lots ─────────────────────────────────────────────
  const local = all.elements.filter(
    (r) => r.tags?.name && r.tags.network && !NETWORKS.has(r.tags.network) && isLocalPick(r.tags),
  );
  const localIds = new Set(local.map((r) => r.id));
  console.log(`Locals triats: ${local.length}`);
  const missing = [...LOCAL_PICKED].filter((n) => !local.some((r) => r.tags?.name === n));
  if (missing.length) console.log(`  que ja no hi són: ${missing.join(' · ')}`);

  // Els lots de sempre primer i els locals a part: els fitxers desats van pel
  // primer identificador, i barrejant-los canviaria què hi ha a cada un.
  const ids = wanted.map((r) => r.id);
  const lots: number[][] = [];
  for (const list of [ids, local.map((r) => r.id)]) {
    for (let i = 0; i < list.length; i += BATCH) lots.push(list.slice(i, i + BATCH));
  }
  wanted.push(...local);
  const geoms = new Map<number, OsmRelationGeom>();

  for (const [i, chunk] of lots.entries()) {
    const file = `osm-routes/geom-${chunk[0]}.json`;
    const cached = existsSync(raw(file));

    const query = `[out:json][timeout:200];\nrel(id:${chunk.join(',')});\nout geom;`;
    const batch = await overpass(query, file);
    for (const el of batch.elements) if (el.type === 'relation') geoms.set(el.id, el);

    process.stdout.write(
      `\r  geometria: ${i + 1}/${lots.length} lots`
      + `${cached ? ' (del disc)' : ''}          `,
    );
    // Overpass és gratuït i compartit. Si el lot ha vingut del disc no hi ha
    // res a esperar; si l'hem demanat, se li dona aire.
    if (!cached) await sleep(2_000);
  }
  // Un lot desat pot ser d'una llista anterior, i llavors li falta algú: es demana
  // a part. Sense això, l'itinerari desapareix com si OSM no en tingués el traçat.
  const absent = wanted.map((r) => r.id).filter((id) => !geoms.has(id));
  if (absent.length) {
    const query = `[out:json][timeout:200];\nrel(id:${absent.join(',')});\nout geom;`;
    const batch = await overpass(query, `osm-routes/geom-extra-${absent[0]}-${absent.length}.json`);
    for (const el of batch.elements) if (el.type === 'relation') geoms.set(el.id, el);
  }
  process.stdout.write('\n\n');

  // ── 3. Territori, per situar cada itinerari ──────────────────────────────
  const municipis = (JSON.parse(readFileSync(build('locations.json'), 'utf8')) as BuildLocation[])
    .filter((l) => l.published && l.level === 'municipi' && l.lat != null && l.lon != null);

  interface ComarcaFeature {
    properties: { code: string; name: string };
    geometry: { type: string; coordinates: number[][][] | number[][][][] };
  }
  const comarques = (JSON.parse(
    readFileSync(build('geo', 'comarques.geojson'), 'utf8'),
  ) as { features: ComarcaFeature[] }).features.map((f) => {
    // MultiPolygon i Polygon: es queden tots els anells exteriors amb el seu bbox.
    const polys = f.geometry.type === 'MultiPolygon'
      ? (f.geometry.coordinates as number[][][][]).map((p) => p[0])
      : [(f.geometry.coordinates as number[][][])[0]];
    return {
      code: f.properties.code,
      rings: polys.map((ring) => {
        const r = ring as Array<[number, number]>;
        return { ring: r, bbox: ringBbox(r) };
      }),
    };
  });

  const comarcaOf = (lat: number, lon: number): string | null => {
    for (const c of comarques) {
      for (const { ring, bbox } of c.rings) {
        if (lon < bbox[0] || lon > bbox[2] || lat < bbox[1] || lat > bbox[3]) continue;
        if (pointInRing(lon, lat, ring)) return c.code;
      }
    }
    return null;
  };

  const nearestOf = (lat: number, lon: number) => {
    let best: { l: BuildLocation; d: number } | null = null;
    for (const l of municipis) {
      const d = distanceM(lat, lon, l.lat as number, l.lon as number) / 1000;
      if (!best || d < best.d) best = { l, d };
    }
    if (!best || best.d > 25) return null;
    return { id: best.l.id, nom: best.l.nom, path: best.l.path, distKm: Math.round(best.d * 10) / 10 };
  };

  /*
   * El lloc que dona la predicció d'un punt de l'itinerari: el més proper, amb
   * cent metres de desnivell comptats com un quilòmetre de distància. Només els
   * que tenen el punt de predicció a la seva cota; un barri fa servir el de la
   * ciutat.
   */
  const candidates = (JSON.parse(readFileSync(build('locations.json'), 'utf8')) as Array<BuildLocation & {
    altitud: number | null; forecastPointId?: string;
  }>).filter((l) => l.published && l.forecastPointId && l.level !== 'barri'
    && l.lat != null && l.lon != null && l.altitud != null);
  const zoneOf = (lat: number, lon: number, alt: number, keep: string | null): string => {
    const score = (l: (typeof candidates)[number]) => {
      const dy = ((l.lat as number) - lat) * 111.2;
      const dx = ((l.lon as number) - lon) * 111.2 * Math.cos((lat * Math.PI) / 180);
      return Math.hypot(dx, dy) + Math.abs((l.altitud as number) - alt) / 100;
    };
    let best = candidates[0];
    let bestS = Infinity;
    let keepS = Infinity;
    for (const l of candidates) {
      const s = score(l);
      if (s < bestS) { bestS = s; best = l; }
      if (l.id === keep) keepS = s;
    }
    // Només es canvia de lloc si l'altre és clarament millor: sense això, entre
    // dos llocs a la mateixa distància la predicció saltaria d'un a l'altre.
    return keep != null && keepS < bestS + 1.5 ? keep : best.id;
  };
  /** Si un topònim és a prop d'un punt: per saber per quin cap comença l'itinerari. */
  const isNear = (name: string | null | undefined, p: { lat: number; lon: number }): boolean => {
    const f = foldPlace(name ?? null);
    return f !== '' && candidates.some((l) => foldPlace(l.nom) === f
      && distanceM(p.lat, p.lon, l.lat as number, l.lon as number) < 3_000);
  };

  // ── 4. Cada itinerari ───────────────────────────────────────────────────
  const dem = createDem(DEM_ZOOM);
  const routes: Route[] = [];
  const dropped: string[] = [];
  const disagree: string[] = [];
  const mended: string[] = [];
  /*
   * La geometria va per `osmId`, **no pel slug**.
   *
   * El slug encara no és el definitiu quan es fa aquest bucle: dues relacions
   * amb el mateix nom en produeixen un d'igual, i el desempat —afegir-hi
   * l'identificador d'OSM— es fa al final, sobre `routes`. Calculant-lo aquí
   * una segona vegada sortia el de sempre, i el fitxer del segon «Camí de Sant
   * Jaume» —232,9 km— va sobreescriure el del primer, de 3,6. La fitxa curta
   * ensenyava el traçat del llarg i l'altra es quedava sense fitxer, tot amb
   * l'execució en verd.
   *
   * La regla que se'n treu: una clau derivada es calcula **un cop**; qui la
   * necessiti, la busca, no la torna a derivar.
   */
  const geometry: Array<{
    osmId: number;
    trace: Array<Array<[number, number]>>;
    profile: Array<[number, number]> | null;
    /** On cau cada punt del perfil, en el mateix ordre: `[lat, lon]`. */
    points: Array<[number, number]> | null;
    /** Quin lloc fa la predicció de cada tros: `[primer punt del perfil, id del lloc]`. */
    zones: Array<[number, string]> | null;
    profileCovered: number;
  }> = [];
  let done = 0;

  for (const rel of wanted) {
    const geom = geoms.get(rel.id);
    let lines = geom ? linesOf(geom) : [];
    const tags = rel.tags as OsmTags;

    if (!lines.length) {
      dropped.push(`${tags.name}: la relació no porta geometria`);
      continue;
    }

    let sewn = stitch(lines);
    if (sewn.covered < PROFILE_MIN_COVERED && geom) {
      const again = sewLoose(geom);
      if (again) { lines = again.lines; sewn = again; mended.push(tags.name); }
    }

    const metres = lengthM(lines);
    if (metres < (/^SL/.test(tags.ref ?? '') && localIds.has(rel.id) ? LOCAL_MIN_M : MIN_LENGTH_M)) {
      dropped.push(`${tags.name}: ${(metres / 1000).toFixed(1)} km, massa curt`);
      continue;
    }

    const pts = samples(lines);
    const heights: number[] = [];
    for (const p of pts) {
      const h = await dem.elevationAt(p.lat, p.lon);
      if (h != null) heights.push(h);
    }

    // Les comarques, mostrejades i sense repetir. De passada surt quina part
    // de l'itinerari cau dins del territori.
    const crossed: string[] = [];
    let inside = 0;
    for (const p of pts) {
      const c = comarcaOf(p.lat, p.lon);
      if (!c) continue;
      inside++;
      if (!crossed.includes(c)) crossed.push(c);
    }
    const insideShare = pts.length ? inside / pts.length : 0;

    if (insideShare < MIN_INSIDE) {
      dropped.push(
        `${tags.name}: només un ${Math.round(insideShare * 100)} % cau a Catalunya`,
      );
      continue;
    }

    /*
     * El traçat i el perfil, que van al fitxer d'aquest itinerari.
     *
     * El traçat es dibuixa via a via i per tant no li cal cap ordre: cada una
     * és un `M` del seu camí. El perfil sí que en necessita, i per això es
     * cusen els extrems; el que no cus prou, no en té.
     */
    const trace = lines.map((l) => simplify(l, TRACE_TOL_M));
    const { chain, covered } = sewn;

    /*
     * Per quin cap comença. La cadena surt en el sentit que toca a la costura,
     * i les hores de pas necessiten el de l'itinerari: el que diuen `from` i
     * `to` quan se'ls troba a prop dels extrems i, si no, l'ordre de les vies
     * a la relació, que és el de qui la va mapar.
     */
    if (chain.length > 1) {
      const a = chain[0];
      const b = chain[chain.length - 1];
      const fwd = Number(isNear(tags.from, a)) + Number(isNear(tags.to, b));
      const back = Number(isNear(tags.from, b)) + Number(isNear(tags.to, a));
      const first = lines[0][0];
      const dA = distanceM(a.lat, a.lon, first.lat, first.lon);
      const dB = distanceM(b.lat, b.lon, first.lat, first.lon);
      if (back > fwd || (back === fwd && dB < dA)) chain.reverse();
    }

    /*
     * La distància s'acumula sobre **tota** la cadena, no d'una mostra a
     * l'altra.
     *
     * Sumant de mostra a mostra, cada revolt entre dues es queda pel camí: a
     * l'Anella Verda de Vic, un itinerari de 26,2 km sortia amb un perfil que
     * s'acabava als 23,5. Un eix que no arriba on diu el titular fa dubtar dels
     * dos números.
     */
    let profile: Array<[number, number]> | null = null;
    let points: Array<[number, number]> | null = null;
    let zones: Array<[number, string]> | null = null;
    if (covered >= PROFILE_MIN_COVERED && chain.length > 1) {
      const walked: Array<[number, number]> = [];
      const where: Array<[number, number]> = [];
      let run = 0;
      let since = SAMPLE_M;
      for (let i = 0; i < chain.length; i++) {
        if (i > 0) {
          const step = distanceM(chain[i - 1].lat, chain[i - 1].lon, chain[i].lat, chain[i].lon);
          run += step;
          since += step;
        }
        // L'últim punt hi entra sempre: és on s'acaba l'itinerari.
        if (since >= SAMPLE_M || i === chain.length - 1) {
          const h = await dem.elevationAt(chain[i].lat, chain[i].lon);
          if (h != null) {
            walked.push([Math.round(run), Math.max(0, Math.round(h))]);
            where.push([Math.round(chain[i].lat * 1e4) / 1e4, Math.round(chain[i].lon * 1e4) / 1e4]);
          }
          since = 0;
        }
      }
      if (walked.length > 3) {
        profile = walked;
        points = where;
        zones = [];
        let at: string | null = null;
        // Es mira cada quilòmetre: entre dos punts de 150 m no canvia el temps.
        for (let i = 0; i < walked.length; i += 7) {
          const id = zoneOf(where[i][0], where[i][1], walked[i][1], at);
          if (id !== at) { zones.push([i, id]); at = id; }
        }
      }
    }

    /*
     * La cadena és un subconjunt de les vies, així que mai no pot ser més
     * llarga que totes juntes. Si algun dia ho és, el cosit s'ha menjat la
     * cua i el perfil seria una invenció: val més aturar-se.
     */
    if (covered > 1.02) {
      throw new Error(
        `${tags.name}: la cadena cosida fa un ${Math.round(covered * 100)} % de la longitud total`,
      );
    }

    geometry.push({
      osmId: rel.id,
      trace: trace.map((l) => l.map((q) => [
        Math.round(q.lat * 1e5) / 1e5, Math.round(q.lon * 1e5) / 1e5,
      ] as [number, number])),
      profile,
      points,
      zones,
      profileCovered: Math.round(covered * 100) / 100,
    });

    const km = Math.round((metres / 1000) * 10) / 10;
    const tagged = tags.distance ? Number(tags.distance.replace(',', '.')) : null;
    const taggedOk = tagged != null && Number.isFinite(tagged) && tagged > 0;
    if (taggedOk && Math.abs(tagged - km) > km * 0.25) {
      disagree.push(`${tags.name}: geometria ${km} km, etiqueta ${tagged} km`);
    }

    /*
     * L'inici, i que sigui de dins.
     *
     * Una relació pot començar a l'altra banda de la frontera —la del Canigó ho
     * fa— i llavors la predicció i el municipi més proper sortirien de fora.
     * Es tria el primer punt de mostreig que cau a Catalunya.
     */
    const start = pts.find((p) => comarcaOf(p.lat, p.lon) != null) ?? lines[0][0];
    routes.push({
      osmId: rel.id,
      slug: slugOf(tags.ref ?? null, tags.name),
      name: tags.name,
      ref: tags.ref ?? null,
      // Els triats de xarxa local van tots com a locals, digui el que digui OSM.
      network: localIds.has(rel.id) ? 'lwn' : tags.network,
      km,
      kmTagged: taggedOk ? tagged : null,
      /*
       * La cota mínima no baixa de zero.
       *
       * Un camí senyalitzat de Catalunya no va per sota del nivell del mar, i
       * el model en dona valors com −4 m als trams de vora la platja: és el
       * soroll d'interpolar entre el terreny i la batimetria. Publicar
       * «−4–966 m» fa dubtar de tota la fila.
       */
      minM: heights.length ? Math.max(0, Math.round(Math.min(...heights))) : null,
      maxM: heights.length ? Math.round(Math.max(...heights)) : null,
      ascentM: tags.ascent && Number.isFinite(Number(tags.ascent)) ? Math.round(Number(tags.ascent)) : null,
      upM: profile ? profile.reduce((s, q, i, p) => s + Math.max(0, i ? q[1] - p[i - 1][1] : 0), 0) : null,
      roundtrip: tags.roundtrip === 'yes' ? true : tags.roundtrip === 'no' ? false : null,
      from: tags.from ?? null,
      to: tags.to ?? null,
      website: tags.website ?? null,
      operator: tags.operator ?? null,
      comarques: crossed,
      insideShare: Math.round(insideShare * 100) / 100,
      start: { lat: start.lat, lon: start.lon },
      nearest: nearestOf(start.lat, start.lon),
    });

    done++;
    if (done % 20 === 0) {
      const s = dem.stats();
      process.stdout.write(
        `\r  itineraris: ${done}/${wanted.length} · tessel·les ${s.downloaded} baixades,`
        + ` ${s.fromDisk} del disc     `,
      );
    }
  }
  process.stdout.write('\n');

  // Slugs repetits: dues rutes amb el mateix nom compartirien adreça.
  const seen = new Map<string, number>();
  for (const r of routes) {
    const prev = seen.get(r.slug);
    if (prev != null) r.slug = `${r.slug}-${r.osmId}`;
    else seen.set(r.slug, r.osmId);
  }

  /*
   * Els eixos, un cop el slug ja està desempatat.
   *
   * Es fa aquí i no a la pàgina perquè és una clau derivada: qui la necessiti
   * la busca. Calculant-la a cada renderitzat, les 683 fitxes tornarien a
   * recórrer les 683 rutes, i el dia que l'ordre canviés de criteri hi hauria
   * dues respostes segons qui fes la pregunta.
   */
  const family = new Map<string, typeof routes>();
  for (const r of routes) {
    if (!r.ref || r.network === 'lwn') continue;
    if (!family.has(r.ref)) family.set(r.ref, []);
    family.get(r.ref)!.push(r);
  }

  let axes = 0;
  let broken = 0;
  for (const [ref, list] of family) {
    if (list.length < 2) continue;
    axes++;
    const ordered = orderLegs(list);
    if (ordered.length !== list.length) {
      throw new Error(`l'eix ${ref} ha perdut etapes en ordenar: ${ordered.length} de ${list.length}`);
    }
    ordered.forEach((r, i) => {
      r.axis = ref;
      r.leg = i + 1;
      r.legs = ordered.length;
      const next = ordered[i + 1];
      r.linked = next != null && !!r.to && foldPlace(r.to) === foldPlace(next.from);
      if (next && !r.linked) broken++;
    });
  }

  // Les variants, i només quan la mare hi és.
  let variants = 0;
  for (const r of routes) {
    const parent = parentRefOf(r.ref);
    if (parent && family.has(parent)) { r.variantOf = parent; variants++; }
  }

  console.log(
    `
Eixos: ${axes} codis amb més d'una etapa`
    + ` · ${routes.filter((r) => r.axis).length} itineraris`
    + ` · ${broken} salts entre trossos`
    + ` · ${variants} variants penjades de la seva mare`,
  );

  /*
   * Primer els que porten codi senyalitzat, que són els que la gent busca pel
   * codi, i amb els números com a números: «GR 2» va abans de «GR 11», que amb
   * una comparació de text quedaria al revés.
   */
  routes.sort((a, b) => {
    if (!!a.ref !== !!b.ref) return a.ref ? -1 : 1;
    const byRef = (a.ref ?? '').localeCompare(b.ref ?? '', 'ca', { numeric: true });
    return byRef || a.name.localeCompare(b.name, 'ca');
  });

  // ── 5. Informe i sortida ────────────────────────────────────────────────
  if (dropped.length) {
    console.log(`\nFora (${dropped.length}):`);
    for (const d of dropped.slice(0, 12)) console.log(`  ${d}`);
    if (dropped.length > 12) console.log(`  …i ${dropped.length - 12} més`);
  }
  if (disagree.length) {
    console.log(`\nLa geometria i l'etiqueta no diuen el mateix (${disagree.length}):`);
    for (const d of disagree.slice(0, 8)) console.log(`  ${d}`);
    if (disagree.length > 8) console.log(`  …i ${disagree.length - 8} més`);
  }

  console.log(`\nCosits saltant talls o sense els accessos: ${mended.length}\n  ${mended.join(' · ')}`);
  const withHeight = routes.filter((r) => r.minM != null).length;
  const s = dem.stats();
  console.log(
    `\n${routes.length} itineraris · ${withHeight} amb cota`
    + ` · ${routes.filter((r) => r.ascentM != null).length} amb desnivell d'OSM`,
  );
  console.log(
    `Model d'elevació: ${s.requested} punts · ${s.downloaded} tessel·les baixades,`
    + ` ${s.fromDisk} del disc, ${s.failed} fallades`,
  );

  const byNet = new Map<string, number>();
  for (const r of routes) byNet.set(r.network, (byNet.get(r.network) ?? 0) + 1);
  console.log(`Per xarxa: ${[...byNet].map(([n, c]) => `${n}=${c}`).join(' · ')}`);

  const dest = build('routes.json');
  writeFileSync(dest, JSON.stringify({
    builtAt: new Date().toISOString(),
    source: 'OpenStreetMap',
    license: 'ODbL 1.0',
    demZoom: DEM_ZOOM,
    sampleM: SAMPLE_M,
    routes,
  }, null, 1), 'utf8');
  console.log(`\n→ data/build/routes.json (${(readFileSync(dest).length / 1024).toFixed(0)} kB)`);

  // Un fitxer per itinerari: només el llegeix la seva fitxa. El nom surt de
  // `routes`, que és on el slug ja està desempatat.
  mkdirSync(build('routes'), { recursive: true });
  const slugOfId = new Map(routes.map((r) => [r.osmId, r.slug]));
  let bytes = 0;
  let withProfile = 0;
  const written = new Set<string>();
  for (const g of geometry) {
    const slug = slugOfId.get(g.osmId);
    if (!slug) throw new Error(`geometria sense itinerari a l'índex: osm ${g.osmId}`);
    if (written.has(slug)) throw new Error(`dues geometries per al mateix slug: ${slug}`);
    written.add(slug);
    const body = JSON.stringify({ slug, ...g });
    writeFileSync(build('routes', `${slug}.json`), body, 'utf8');
    bytes += body.length;
    if (g.profile) withProfile++;
  }
  // Cap itinerari sense el seu fitxer: la fitxa el llegeix sense preguntar.
  const orphan = routes.filter((r) => !written.has(r.slug));
  if (orphan.length) {
    throw new Error(`${orphan.length} itineraris sense geometria: ${orphan.slice(0, 3).map((r) => r.slug).join(', ')}`);
  }
  console.log(`→ data/build/routes/ · ${geometry.length} fitxers, ${(bytes / 1024 / 1024).toFixed(2)} MB`);
  console.log(`  amb perfil d'alçades: ${withProfile} de ${geometry.length}`
    + ` (la resta, vies que no cusen prou)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
