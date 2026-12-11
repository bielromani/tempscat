import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NextConfig } from 'next';

/*
 * Les 43 comarques, per acotar la capçalera de les fitxes.
 *
 * `/:a/:b` i `/:a/:b/:c` també casarien `/api/lloc/<c>/<m>` o
 * `/senderisme/rutes/eix/<ref>`, que tenen la seva pròpia memòria cau. Amb el
 * primer tram limitat als slugs de comarca només hi entren les fitxes.
 */
const COMARQUES = (JSON.parse(readFileSync(join(process.cwd(), 'data', 'build', 'comarques.json'), 'utf8')) as Array<{ slug: string }>)
  .map((c) => c.slug)
  .join('|');

/*
 * ── Les pàgines amb dades d'ara ─────────────────────────────────────────────
 *
 * Totes les que ensenyen una lectura, un radar, un avís o un cel calculat amb
 * l'hora. Es generen **a cada petició** (`dynamic = 'force-dynamic'` a la
 * pàgina) i el CDN de Vercel les guarda cinc minuts.
 *
 * ## Per què no ISR
 *
 * Perquè ISR serveix primer la còpia que té i la refà després, tingui l'edat
 * que tingui. En un web amb milers de pàgines i poques visites per pàgina, això
 * vol dir que qui entra veu gairebé sempre la còpia vella: la temperatura de fa
 * hores i, a les fitxes, **el cel de fa hores** —la nit dibuixada a mig matí—,
 * i en recarregar surt la bona. Mesurat el 29 de setembre de 2026: 20 de 40
 * fitxes sortien amb 1,3 a 5,8 hores. No hi ha manera de dir-li a ISR «si és
 * més vella que això, espera't».
 *
 * Amb la pàgina dinàmica i `max-age` al CDN —sense `stale-while-revalidate`—
 * sí: passats els cinc minuts, el CDN no serveix la vella, la torna a demanar.
 * Ningú no veu mai res de més de cinc minuts, i qui paga la generació és qui la
 * veu.
 *
 * ## Per què cinc minuts
 *
 * La XEMA publica cada mitja hora i el worker la baixa cada deu: més curt no
 * afegiria cap número nou. El que sí que es mou és el sol —un grau i quart en
 * cinc minuts—, i això el cel del titular ho aguanta.
 *
 * `Vercel-CDN-Cache-Control` i no `Cache-Control` perquè només el llegeix el
 * CDN de Vercel: el navegador no guarda res i torna a preguntar sempre.
 *
 * ## I el desplegament
 *
 * Aquestes pàgines ja no es pregeneren al build: 947 municipis, 683 itineraris
 * i 189 estacions menys, que eren gairebé tot el gigabyte de cada desplegament.
 *
 * Si s'afegeix una pàgina amb dades d'ara, va a **tots dos llocs**: aquí i el
 * `force-dynamic` de la pàgina. Amb només la capçalera, ISR segueix manant;
 * amb només el `force-dynamic`, es genera a cada visita sense cap memòria.
 */
const LIVE_PAGES = [
  '/',
  `/:comarca(${COMARQUES})`,
  `/:comarca(${COMARQUES})/:municipi`,
  `/:comarca(${COMARQUES})/:municipi/:entitat`,
  '/radar',
  '/mapa',
  '/avisos',
  '/avisos/alertes', // el `?lloc=` la fa dinàmica
  '/mar',
  '/nautica',
  '/neu',
  '/senderisme',
  '/senderisme/rutes', // no és d'ara, però el cercador (`?q=`) la fa dinàmica
  '/senderisme/rutes/:slug',
  '/cims/:slug',
  '/senderisme/rutes/eix/:ref',
  '/senderisme/rutes/zona/:zona', // el filtre la fa dinàmica
  '/cameres',
  '/cameres/:slug',
  '/estacions',
  '/estacions/:codi',
  '/ranquings',
  '/aigua',
  '/aire',
  '/estat',
  '/dades/encert',
  '/widget', // el `?lloc=` la fa dinàmica
];

/** Les rutes que no són pàgines i que tenen un segment dinàmic. Vegeu `rewrites()`. */
const NOT_PAGES = '(?!api/|widget/|base/|relleu/|vent/|radar/t/|radar/p/|cameres/i/|mapa/geo/|avisos/feed|sitemap/|_next/)';

/** El castellà: qualsevol domini que comenci per `es.` (`es.tempscat.cat`, `es.localhost`). */
const ES_HOST = { type: 'host' as const, value: 'es\\..*' };

const nextConfig: NextConfig = {
  /*
   * El territorio tiene que viajar con las funciones.
   *
   * `territory.ts` y `weather.ts` leen con `readFileSync(join(process.cwd(),
   * 'data', …))`, una ruta que se construye en tiempo de ejecución. El trazado
   * de ficheros de Next mira los `import` y las rutas literales, así que **no
   * puede verla**: sin esta lista, el despliegue sube el código y deja los
   * datos en casa.
   *
   * No falla en local, donde el directorio está de todos modos. Falla en
   * producción, y falla en silencio: las páginas se generan con `null` en todo.
   *
   * `data/cache/` no está aquí a propósito. Son datos vivos y no pueden viajar
   * dentro de un despliegue: se leen del almacén de objetos.
   */
  outputFileTracingIncludes: {
    // I la lletra de les imatges per compartir, que `src/lib/og.tsx` llegeix igual: en temps d'execució.
    '/**': ['./data/build/**', './assets/fonts/**'],
    // Les icones del widget, que van incrustades a l'HTML: vegeu `iconUri()` a `src/lib/widget.ts`.
    '/widget/[...lloc]': ['./public/icons/w/**'],
  },

  /*
   * I a l'inrevés: les dades vives no viatgen mai dins d'un desplegament.
   *
   * `cache-store.ts` construeix la ruta de `data/cache/` en temps d'execució, i
   * el traçador, que no la pot resoldre, avisava que podia enganxar-ho tot.
   * En producció es llegeix del magatzem; si un dia el directori existís al
   * disc del build, pujaria centenars de megues que ningú no llegiria.
   */
  outputFileTracingExcludes: {
    '/**': ['./data/cache/**', './data/raw/**'],
  },

  /*
   * El relleu no canvia mai, i porta la versio al nom.
   *
   * Next serveix `public/` amb `max-age=0, must-revalidate`, que per a una
   * imatge de 183 kB que apareix a cada visita del radar vol dir una peticio de
   * validacio cada vegada. Amb la versio al nom del fitxer es pot dir
   * `immutable` sense mentir: si algun dia es recalcula, sera `relleu-v2.png`.
   */
  /*
   * `/bolets` se retiró, y una URL publicada no se deja caer en un 404.
   *
   * La página ordenó durante meses las 189 estaciones por lluvia acumulada
   * bajo un título que prometía setas, y eso era ordenar **aparatos** para
   * contestar una pregunta sobre **bosques**: decía dónde hay pluviómetro y
   * dónde descargó la última tormenta. Se corregiría con una capa de usos del
   * suelo, que no tenemos, así que no se corrige: se quita.
   *
   * Lo que sí seguía siendo cierto —cuánta agua ha caído y dónde— vive en dos
   * sitios mejores: la lista de lluvia de `/ranquings`, que es adonde apunta
   * esto, y el bloque de cada ficha, que contesta la pregunta donde se hace,
   * con la estación que la mide y su distancia.
   *
   * Permanente y no temporal: no va a volver.
   */
  async redirects() {
    return [
      /*
       * `tempscat.vercel.app` és el web sencer una segona vegada, i el rastrejava
       * un robot. Les pàgines ja hi portaven la canònica a `tempscat.cat`, però
       * OAI-SearchBot no se'n fa res: el 6 de novembre de 2026 hi va fer 14.624
       * de les 45.600 peticions que van haver de generar una pàgina en dotze
       * hores —el 32 %—, totes duplicades de les de `tempscat.cat`. Amb la
       * redirecció no es genera res: la contesta l'encaminador de Vercel, abans
       * de cap funció. `www.` i `tempcat.cat` ja redirigeixen des del panell de
       * dominis; aquest va aquí perquè quedi escrit al repositori i no depengui
       * d'un ajust que cap prova no veu.
       */
      {
        source: '/:path*',
        has: [{ type: 'host' as const, value: 'tempscat\\.vercel\\.app' }],
        destination: 'https://tempscat.cat/:path*',
        permanent: true,
      },
      { source: '/bolets', destination: '/ranquings', permanent: true },
      // El mapa que es mou i el radar es van fer una sola pàgina el 6 d'octubre de 2026.
      { source: '/mapa/interactiu', destination: '/radar', permanent: true },
      /*
       * Quatre barris van tenir fitxa un dia (12 d'octubre de 2026) i la van
       * perdre quan el criteri va passar a demanar una estació pròpia: els mesura
       * la del Raval, com al centre. Porten a la ciutat, que és el seu temps.
       */
      ...['can-baro', 'el-carmel', 'la-vall-d-hebron', 'la-salut'].map((b) => ({
        source: `/barcelones/barcelona/${b}`, destination: '/barcelones/barcelona', permanent: true,
      })),
    ];
  },

  /*
   * L'iPhone demana `/apple-touch-icon.png` per la seva compte quan algú desa el
   * web a la pantalla d'inici o el comparteix, sense mirar l'enllaç de la pàgina,
   * i Next la serveix a `/apple-icon.png`. Eren unes quaranta 404 a la setmana.
   */
  async rewrites() {
    return {
      // `/sitemap.xml` ja és de la convenció de `sitemap.ts`, que amb
      // `generateSitemaps()` hi dona un 404 i no deixa posar-hi cap ruta: l'índex
      // viu a una altra adreça i s'hi arriba abans.
      beforeFiles: [{ source: '/sitemap.xml', destination: '/sitemap-index.xml' }],
      /*
       * ── L'idioma surt del domini ──────────────────────────────────────────
       *
       * Les pàgines viuen a `app/[lang]/…`, i aquí s'hi posa l'idioma:
       * `es.tempscat.cat/radar` es fa amb `/es/radar` i `tempscat.cat/radar`,
       * amb `/ca/radar`. Qui navega no veu mai el prefix. El perquè del
       * subdomini és a `src/lib/lang.ts`.
       *
       * `afterFiles`, perquè abans hi passin els fitxers de `public/` i les
       * rutes fixes (`/api/cerca`, `/sitemap.xml`). Les rutes de dades amb
       * segments dinàmics —tessel·les, imatges, el feed— es comproven
       * **després** d'aquestes reescriptures, i per això van excloses a mà a
       * `NOT_PAGES`: sense això, `/base/9/260/190` es tornaria
       * `/ca/base/9/260/190` i el mapa es quedaria sense fons. Si s'afegeix
       * una ruta de dades amb un segment dinàmic, va a la llista.
       *
       * `/ca/…` i `/es/…` escrits a mà **no** s'exclouen: es tornen
       * `/ca/ca/…`, que és un 404. Si no, cada pàgina tindria una segona adreça.
       */
      afterFiles: [
        { source: '/apple-touch-icon:variant(.*).png', destination: '/apple-icon.png' },
        { source: '/', has: [ES_HOST], destination: '/es' },
        { source: `/:path(${NOT_PAGES}.+)`, has: [ES_HOST], destination: '/es/:path' },
        { source: '/', destination: '/ca' },
        { source: `/:path(${NOT_PAGES}.+)`, destination: '/ca/:path' },
      ],
      fallback: [],
    };
  },

  async headers() {
    return [
      {
        source: '/relleu-:version.png',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      /*
       * Les icones del temps i les textures del cel, una setmana al navegador.
       * Per defecte `public/` surt amb `max-age=0, must-revalidate`, i això vol
       * dir que cada visita torna a preguntar per cada fitxer: 19 de les 43
       * peticions al CDN d'una fitxa, i una petició contestada amb un 304 compta
       * igual que una de servida. Els noms no porten versió: **si es canvia una
       * textura o una icona, es canvia el nom**, o qui ja l'ha vista la seguirà
       * veient vella fins a una setmana.
       */
      ...['/icons/:path*', '/cel/:path*'].map((source) => ({
        source,
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }],
      })),
      // Ver «Les pàgines amb dades d'ara», a dalt.
      ...LIVE_PAGES.map((source) => ({
        source,
        headers: [{ key: 'Vercel-CDN-Cache-Control', value: 'max-age=300' }],
      })),
    ];
  },
};

export default nextConfig;
