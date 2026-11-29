/**
 * Els cims que la gent busca, amb el lloc que en fa la predicció.
 *
 *   npm run data:cims
 *
 * ## D'on surten
 *
 * De **Wikidata**, que és CC0: nom, coordenades i altitud, sense cap condició.
 * El Puigmal, la Pica o la Mola no són cap itinerari senyalitzat ni cap poble,
 * i «el temps al Puigmal» és una pregunta que el web no podia contestar.
 *
 * ## Quins
 *
 * A Wikidata n'hi ha uns cinc mil entre aquí i els veïns, i la majoria són
 * turons que ningú no busca. Es queden els que tenen article a **set
 * Viquipèdies o més** —els d'entre dos i cinc els va crear un robot— i una
 * llista triada a mà. Tots han de ser dins de Catalunya, o a menys de 400 m de
 * la ratlla, que és on són els cims de frontera, i a 450 m o més: més avall, la
 * fitxa del poble del costat ja diu el mateix.
 *
 * ## L'altitud es comprova
 *
 * Contra el model d'elevació: el Mont Tàber hi és amb 17 metres. Si se'n
 * separen més de 250, o la coordenada o l'altitud no és bona, i el cim es queda
 * fora. (El píxel del model és de 57 m: un cim escarpat hi surt baix.)
 *
 * Sortida: data/build/cims.json, que es versiona. No crea cap punt de
 * predicció: fa servir el del lloc més proper, com els itineraris.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { slugify } from './lib/catalan.ts';
import { createDem } from './lib/dem.ts';
import { pointInRing } from './lib/geo.ts';
import { fetchJson, sleep } from './lib/http.ts';
import { build, raw } from './lib/paths.ts';
import { skyline } from './lib/skyline.ts';

interface RawPeak { qid: string; links: number; nom: string; es: string | null; ele: number; lat: number; lon: number }

const MIN_LINKS = 7;
const MIN_M = 450;
const MAX_DIFF_M = 250;

/** Massissos, barris i noms que es repeteixen: el seu cim ja hi és amb el seu nom. */
const OUT = new Set([
  'Montserrat', 'Collserola', 'massís del Montnegre', 'Puigsacalm Xic', 'Montjuïc',
  // D'Andorra del tot, tot i que la ratlla és a tocar.
  'Comapedrosa', 'Roca Entravessada',
  'Pic Petit de Segre', 'Tossal del Rei', 'Mont Tàber', 'serra de Granera', 'serra del Tallat',
]);

/** Els que Wikidata té amb pocs articles i tothom coneix: pel seu identificador. */
const PICKED = new Set([
  'la Mola', 'el Taga', 'Taga', 'Turó de Morou', 'la Mussara', 'el Cogulló de Cabrera', 'Cabrera',
  'Piló dels Senyalets', 'Roca Corbatera', 'Sant Alís', 'Gra de Fajol', 'Pic de Salòria', 'Cap del Verd',
  'Puig de Sant Amand', 'Pic de Contraix', 'Torreta de Montsià', 'Costa Pubilla', 'Puig Estela', 'Bellmunt',
  'Tuc de Contesa', 'Montlude', 'Sant Mamet', 'Pic Negre d\'Urgell', 'era Entecada',
  'el Sui', 'Puig Cerverís', 'Turó de la Creu de Gurb', 'Sant Corneli', 'Pic de Marimanya',
]);

/** Com en diu tothom, quan l'etiqueta de Wikidata és massa curta per entendre's sola. */
const NAMES: Record<string, string> = {
  'la Tosa': "Tosa d'Alp",
  'el Mont': 'Mare de Déu del Mont',
  'el Caro': 'Mont Caro',
  'el Far': 'Santuari del Far',
  'rodó de Canalbona': 'Rodó de Canalbona',
  'pic de Baiau': 'Pic de Baiau',
  'volcà del Montsacopa': 'Volcà del Montsacopa',
  'puntal dels Escambrons': 'Puntal dels Escambrons',
};

/**
 * El nom amb article, per escriure «al Puigmal» i «a la Pica d'Estats».
 *
 * La muntanya en porta gairebé sempre, i l'etiqueta de Wikidata gairebé mai.
 * Surt de la primera paraula; les advocacions i uns quants noms no en porten.
 */
const NO_ARTICLE = /^(Sant|Santa|Cabrera|Bellmunt|Milany|Rocallarga|Comabona|Comanegra)\b/;
const FEMALE = /^(Pica|Punta|Mola|Miranda|Torreta|Creu|Roca|Costa|Còpia|Tosa|Mare)\b/;

function withArticle(nom: string): string {
  if (/^(el|la|els|les|era) |^l'/.test(nom) || NO_ARTICLE.test(nom)) return nom;
  if (/^(Penyes|Roques)\b/.test(nom)) return `les ${nom}`;
  if (/^Cingles\b/.test(nom)) return `els ${nom}`;
  return `${FEMALE.test(nom) ? 'la' : 'el'} ${nom}`;
}

interface Entity { labels?: Record<string, { value: string }>; sitelinks?: Record<string, unknown> }

async function download(): Promise<RawPeak[]> {
  const rows = new Map<string, { links: number; ele: number; lat: number; lon: number }>();
  for (let x = 0.1; x < 3.3; x += 0.8) {
    const q = `SELECT ?m ?coord ?ele ?links WHERE { hint:Query hint:optimizer "None".
      SERVICE wikibase:box { ?m wdt:P625 ?coord.
        bd:serviceParam wikibase:cornerSouthWest "Point(${x.toFixed(2)} 40.5)"^^geo:wktLiteral.
        bd:serviceParam wikibase:cornerNorthEast "Point(${(x + 0.82).toFixed(2)} 42.9)"^^geo:wktLiteral. }
      ?m wdt:P2044 ?ele. ?m wikibase:sitelinks ?links. ?m wdt:P31 ?t.
      VALUES ?t { wd:Q8502 wd:Q207326 wd:Q54050 wd:Q8072 } }`;
    const res = await fetchJson<{ results: { bindings: Array<Record<string, { value: string }>> } }>(
      `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { timeoutMs: 120_000 },
    );
    for (const b of res.results.bindings) {
      const m = /Point\(([-\d.]+) ([-\d.]+)/.exec(b.coord.value);
      if (m) rows.set(b.m.value.split('/').pop()!, { links: Number(b.links.value), ele: Number(b.ele.value), lon: Number(m[1]), lat: Number(m[2]) });
    }
    await sleep(3_000);
  }
  const ids = [...rows].filter(([, r]) => r.links >= 2).map(([id]) => id);
  const out: RawPeak[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const res = await fetchJson<{ entities: Record<string, Entity> }>(
      'https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels&languages=ca%7Ces&ids='
      + ids.slice(i, i + 50).join('%7C'), { timeoutMs: 60_000 },
    );
    for (const [qid, e] of Object.entries(res.entities)) {
      const nom = e.labels?.ca?.value;
      if (nom) out.push({ qid, nom, es: e.labels?.es?.value ?? null, ...rows.get(qid)! });
    }
    // Amb menys pausa, Wikidata respon 429.
    await sleep(4_000);
  }
  return out;
}

async function main() {
  const cache = raw('cims-wikidata.json');
  if (!existsSync(cache)) writeFileSync(cache, JSON.stringify(await download()), 'utf8');
  const all = JSON.parse(readFileSync(cache, 'utf8')) as RawPeak[];

  interface Feature { properties: { code: string }; geometry: { type: string; coordinates: number[][][] | number[][][][] } }
  const comarques = (JSON.parse(readFileSync(build('geo', 'comarques.geojson'), 'utf8')) as { features: Feature[] }).features
    .map((f) => ({
      code: f.properties.code,
      rings: (f.geometry.type === 'MultiPolygon'
        ? (f.geometry.coordinates as number[][][][]).map((p) => p[0])
        : [(f.geometry.coordinates as number[][][])[0]]) as Array<Array<[number, number]>>,
    }));
  const inside = (lat: number, lon: number) => comarques.find((c) => c.rings.some((r) => pointInRing(lon, lat, r)))?.code ?? null;
  const comarcaOf = (lat: number, lon: number): string | null => {
    for (const [a, b] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-0.7, -0.7], [-0.7, 0.7], [0.7, -0.7], [0.7, 0.7]]) {
      const c = inside(lat + a * 0.0036, lon + b * 0.0049);
      if (c) return c;
    }
    return null;
  };

  const places = (JSON.parse(readFileSync(build('locations.json'), 'utf8')) as Array<{
    id: string; level: string; published: boolean; lat: number | null; lon: number | null; altitud: number | null; forecastPointId?: string;
  }>).filter((l) => l.published && l.forecastPointId && l.level !== 'barri' && l.lat != null && l.altitud != null);

  const dem = createDem();
  const kept: Array<RawPeak & { slug: string; alt: number; comarca: string; zone: string }> = [];
  const bad: string[] = [];
  for (const p of all.sort((a, b) => b.links - a.links)) {
    if (OUT.has(p.nom) || !(p.links >= MIN_LINKS || PICKED.has(p.nom)) || p.ele < MIN_M) continue;
    // Un nom de la llista triada és **un** cim: el que té més articles.
    if (p.links < MIN_LINKS && kept.some((k) => k.nom === p.nom)) continue;
    const comarca = comarcaOf(p.lat, p.lon);
    if (!comarca) continue;
    const ground = await dem.elevationAt(p.lat, p.lon);
    if (ground == null || Math.abs(ground - p.ele) > MAX_DIFF_M) {
      bad.push(`${p.nom}: ${Math.round(p.ele)} m, i el model hi diu ${ground == null ? '—' : Math.round(ground)}`);
      continue;
    }
    // Dos cims a menys de 300 m amb el mateix nom són el mateix, escrit dues vegades.
    if (kept.some((k) => Math.hypot((k.lat - p.lat) * 111_200, (k.lon - p.lon) * 82_500) < 300)) continue;
    let best = places[0];
    let bestS = Infinity;
    for (const l of places) {
      const s = Math.hypot((l.lat! - p.lat) * 111.2, (l.lon! - p.lon) * 111.2 * Math.cos((p.lat * Math.PI) / 180))
        + Math.abs(l.altitud! - p.ele) / 100;
      if (s < bestS) { bestS = s; best = l; }
    }
    const base = slugify(NAMES[p.nom] ?? p.nom);
    const slug = kept.some((k) => k.slug === base) ? `${base}-${Math.round(p.ele)}` : base;
    if (kept.some((k) => k.slug === slug && k.alt === Math.round(p.ele))) continue;
    if (kept.some((k) => k.slug === slug)) throw new Error(`dos cims amb la mateixa adreça: ${slug}`);
    kept.push({ ...p, slug, alt: Math.round(p.ele), comarca, zone: best.id });
  }

  // Els itineraris que hi passen: un vèrtex del traçat a menys de 300 m.
  const index = (JSON.parse(readFileSync(build('routes.json'), 'utf8')) as { routes: Array<{ slug: string; km: number }> }).routes;
  const passing = new Map<string, Array<{ slug: string; km: number }>>();
  for (const r of index) {
    const { trace } = JSON.parse(readFileSync(build('routes', `${r.slug}.json`), 'utf8')) as { trace: Array<Array<[number, number]>> };
    for (const k of kept) {
      const cos = Math.cos((k.lat * Math.PI) / 180);
      if (trace.some((l) => l.some(([la, lo]) => Math.hypot((la - k.lat) * 111_200, (lo - k.lon) * 111_200 * cos) < 300))) {
        passing.set(k.slug, [...(passing.get(k.slug) ?? []), r]);
      }
    }
  }

  const sky: Record<string, { from: string; near: number[]; far: number[] }> = {};
  for (const k of kept) sky[k.slug] = await skyline(dem, k);
  writeFileSync(build('cims-siluetes.json'), JSON.stringify(sky), 'utf8');

  kept.sort((a, b) => b.alt - a.alt);
  writeFileSync(build('cims.json'), JSON.stringify({
    builtAt: new Date().toISOString(),
    source: 'Wikidata',
    license: 'CC0',
    cims: kept.map(({ slug, nom, alt, lat, lon, comarca, zone, qid }) => ({
      slug, nom: NAMES[nom] ?? nom, full: withArticle(NAMES[nom] ?? nom), alt, lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4, comarca, zone, qid,
      // Els més curts: un GR de tres-cents quilòmetres no és com s'hi puja.
      routes: (passing.get(slug) ?? []).sort((a, b) => a.km - b.km).slice(0, 6).map((r) => r.slug),
    })),
  }, null, 1), 'utf8');
  console.log(`${kept.length} cims de ${all.length}`);
  console.log(`Fora perquè l'altitud no quadra (${bad.length}):\n  ${bad.join('\n  ')}`);
  console.log(kept.map((k) => `${k.nom} ${k.alt}`).join(' · '));
}

main().catch((err) => { console.error(err); process.exit(1); });
