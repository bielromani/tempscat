import type { MetadataRoute } from 'next';
import { allPublishedPaths, buildSummary, operativeStations } from '@/lib/territory';
import { cameraSlugs } from '@/lib/cameras';
import { allCims } from '@/lib/cims';
import { routeZones } from '@/lib/routes-mini';
import { allAxes, routeSlugs } from '@/lib/routes';
import { headers } from 'next/headers';
import { ES_PUBLIC, IS_PRODUCTION, absolute } from '@/lib/site';
import { langFromHost, type Lang } from '@/lib/lang';

/**
 * Los sitemaps, partidos por tipo de página.
 *
 * ## Por qué partidos si caben en uno
 *
 * El límite son 50.000 URL por fichero y aquí hay 4.500: cabrían de sobra en
 * uno solo. Se parten igualmente **porque el riesgo declarado del proyecto es
 * el *index bloat***, y Search Console informa de cobertura por sitemap. Con
 * cuatro ficheros se ve por separado cuántas comarcas, cuántos municipios y
 * cuántos nuclis entran en el índice; con uno solo se ve un número que no dice
 * nada. La respuesta a «¿merece la pena publicar 3.300 nuclis?» sale de esa
 * separación y de ninguna otra parte.
 *
 * ## Sobre `lastModified`
 *
 * Se usa **la fecha de construcción del territorio**, no la del último dato.
 *
 * Es tentador poner la hora de la última observación, porque el contenido de
 * verdad cambia cada diez minutos. Pero decirle a un buscador que 4.293 páginas
 * se han modificado hace diez minutos, cada diez minutos, no consigue que las
 * rastree más: consigue que deje de creerse el campo. `lastModified` es para
 * cambios de contenido estructural —una ubicación nueva, un texto reescrito—, y
 * eso es exactamente lo que marca `builtAt`.
 *
 * ## `priority` y `changeFrequency`
 *
 * Google dice abiertamente que los ignora. Se incluye solo `priority`, derivada
 * del nivel, porque otros rastreadores sí la miran y cuesta cero. No se incluye
 * `changeFrequency`: sería una promesa que no cumpliríamos.
 */

/** Los cuatro ficheros. Los enumera también robots.txt, que es quien los anuncia. */
export const SITEMAP_KINDS = ['tematiques', 'comarques', 'municipis', 'nuclis', 'rutes', 'cims'] as const;
type Kind = typeof SITEMAP_KINDS[number];

/**
 * Cada domini publica les seves adreces: `es.tempscat.cat/sitemap/…` dona les
 * del castellà. Amb el castellà publicat, cada adreça porta també la de l'altra
 * llengua (`hreflang`), com fa la capçalera de la pàgina amb `alternatesFor`.
 */
function urlsFor(lang: Lang) {
  return (path: string) => ({
    url: absolute(path, lang),
    ...(ES_PUBLIC ? { alternates: { languages: { ca: absolute(path, 'ca'), es: absolute(path, 'es') } } } : {}),
  });
}
type At = ReturnType<typeof urlsFor>;

export async function generateSitemaps() {
  return SITEMAP_KINDS.map((id) => ({ id }));
}

/**
 * Páginas que no salen del territorio: portada, temáticas, estaciones y cámaras.
 *
 * Las cámaras son las únicas de este fichero que salen de un dato vivo y no del
 * territorio construido, así que esta función es asíncrona por ellas. Si el
 * worker no ha corrido nunca la lista viene vacía y el sitemap sale sin ellas,
 * que es preferible a anunciar veinticuatro URL que darían 404.
 */
async function thematic(lastModified: Date, at: At): Promise<MetadataRoute.Sitemap> {
  const fixed: Array<[string, number]> = [
    ['/', 1],
    ['/cerca', 0.6],
    ['/mapa', 0.9],
    ['/radar', 0.9],
    ['/avisos', 0.9],
    ['/ranquings', 0.8],
    ['/mar', 0.8],
    ['/aigua', 0.7],
    ['/neu', 0.7],
    ['/aire', 0.7],
    ['/senderisme', 0.7],
    ['/nautica', 0.7],
    ['/estacions', 0.6],
    ['/dades', 0.5],
    ['/dades/encert', 0.4],
    ['/estat', 0.4],
    ['/cameres', 0.7],
    ['/senderisme/rutes', 0.7],
    ['/cims', 0.7],
    ['/avis-legal', 0.1],
    ['/privacitat', 0.1],
  ];

  return [
    ...fixed.map(([path, priority]) => ({
      ...at(path), lastModified, priority,
    })),
    ...operativeStations().map((s) => ({
      ...at(`/estacions/${s.codi}`), lastModified, priority: 0.5,
    })),
    ...(await cameraSlugs()).map((slug) => ({
      ...at(`/cameres/${slug}`), lastModified, priority: 0.5,
    })),
  ];
}

/**
 * En Next 16 el `id` llega **como promesa**, no como cadena.
 *
 * El route handler que genera Next llama a `handler({ id: targetIdPromise })`.
 * Comparar esa promesa con `'tematiques'` da falso siempre, así que los cuatro
 * ficheros caían en la última rama y servían **los mismos 3.303 nuclis** — y la
 * portada, las temáticas y las 190 estaciones no salían en ningún sitemap.
 *
 * Nada fallaba: cuatro XML válidos, con 200, con URLs correctas. Solo que las
 * mismas cuatro veces.
 *
 * Se espera con `await`, que funciona igual si algún día vuelve a ser un valor.
 */
export default async function sitemap(
  { id }: { id: Kind | Promise<Kind> },
): Promise<MetadataRoute.Sitemap> {
  // Un preview no publica sitemap. Si lo publicara, estaría ofreciendo a
  // indexar 4.500 copias de un sitio que ya existe en otra URL.
  if (!IS_PRODUCTION) return [];

  // El castellà, mentre no es publica, no ofereix res a indexar: vegeu `ES_PUBLIC`.
  const lang = langFromHost((await headers()).get('host'));
  if (lang === 'es' && !ES_PUBLIC) return [];
  const at = urlsFor(lang);

  const kind = await id;
  const lastModified = new Date(String(buildSummary().builtAt));

  if (kind === 'tematiques') return thematic(lastModified, at);

  /*
   * Els itineraris, al seu fitxer.
   *
   * Són 683 adreces noves de cop, i el risc declarat d'aquest projecte és
   * justament l'inflament de l'índex. Amb un fitxer propi, Search Console diu
   * quantes n'entren de veritat i la decisió d'ampliar-ho —o de retirar-ho— es
   * pren mirant un número, no una intuïció.
   */
  if (kind === 'rutes') {
    /*
     * Els eixos van primer i amb més prioritat que les seves etapes.
     *
     * «GR 92» és el que la gent escriu; «Catalunya E17» no ho escriu ningú.
     * Són quinze adreces que expliquen dues-centes nou, i posar-les al mateix
     * nivell que una etapa solta seria dir-li a l'indexador que totes valen
     * igual.
     */
    return [
      ...routeZones().map((z) => ({ ...at(`/senderisme/rutes/zona/${z.slug}`), lastModified, priority: 0.6 })),
      ...allAxes().map((a) => ({
        ...at(`/senderisme/rutes/eix/${a.slug}`),
        lastModified,
        priority: 0.6,
      })),
      ...routeSlugs().map((slug) => ({
        ...at(`/senderisme/rutes/${slug}`),
        lastModified,
        priority: 0.5,
      })),
    ];
  }

  if (kind === 'cims') {
    return allCims().map((c) => ({ ...at(`/cims/${c.slug}`), lastModified, priority: 0.6 }));
  }

  const wanted = kind === 'comarques'
    ? (level: string) => level === 'comarca'
    : kind === 'municipis'
      ? (level: string) => level === 'municipi'
      : (level: string) => level !== 'comarca' && level !== 'municipi';

  // La prioridad sale del nivel de indexación, que es el que ya decide cuánta
  // atención merece cada ruta en el resto del sitio.
  const byTier: Record<string, number> = { A: 0.9, B: 0.7, C: 0.5, D: 0.3 };

  return allPublishedPaths()
    .filter((p) => wanted(p.level))
    .map((p) => ({
      ...at(p.path),
      lastModified,
      priority: byTier[p.tier] ?? 0.5,
    }));
}
