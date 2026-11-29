import type { Metadata } from 'next';
import Link from '@/components/Link';
import { allAxes, allRoutes, type Route } from '@/lib/routes';
import { allComarques } from '@/lib/territory';
import { comarcaName, deName, int, num, placeName } from '@/lib/format';
import { fold, match } from '@/lib/search-match';
import { routeZones } from '@/lib/routes-mini';
import { zoneLabel } from '@/lib/zones';
import { getLang } from '@/lib/i18n';
import { tr } from '@/lib/lang';
import { RouteCards } from '@/components/RouteCards';
import { ZonesMap } from '@/components/ZonesMap';
import { External } from '@/components/External';
import { JsonLd, breadcrumbLd, graph } from '@/components/JsonLd';
import { PageHero, Section } from '@/components/PageHero';
import { Fold } from '@/components/Fold';
import { alternatesFor } from '@/lib/site';

/**
 * Els itineraris de senderisme senyalitzats de Catalunya.
 *
 * ## Què hi ha i què no
 *
 * Els de xarxa nacional i regional —els GR i els PR-C, amb marques de pintura i
 * codi oficial— i, dels de xarxa local, una tria: els SL-C de cinc quilòmetres o
 * més, els TC de la Cerdanya i un centenar d'excursions conegudes. La resta són
 * itineraris municipals que ningú no busca pel nom. Vegeu `12-routes.ts`.
 *
 * ## La distància és la nostra i la cota també
 *
 * L'etiqueta `distance` d'OSM la tecleja qui mapa, i es nota: hi havia cinc
 * rutes seguides amb exactament «15.0 km». La que es publica es calcula de la
 * geometria. Les cotes surten del model d'elevació, a 57 m de píxel.
 *
 * El **desnivell acumulat** només surt quan OSM el porta. Amb un model de 57 m
 * el número sortiria curt i ningú no ho veuria.
 *
 * ## Aquí el mapa i el cercador; les targetes, a cada zona
 *
 * Les 901 files eren 890 kB d'HTML en una sola pàgina. Des del 29 de novembre de
 * 2026, aquí hi ha el mapa amb tots els camins, les zones i els més coneguts, i
 * cada zona té la seva pàgina, amb el perfil de cada itinerari dibuixat.
 */

export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLang();
  return {
    title: tr(lang, 'Itineraris de senderisme senyalitzats de Catalunya', 'Rutas de senderismo señalizadas de Cataluña'),
    description: tr(lang,
      'Els GR, els PR-C i els senders locals de Catalunya amb la distància, les cotes per on passen i '
      + 'les comarques que travessen. Amb la predicció a l\'altura de cada itinerari.',
      'Los GR, los PR-C y los senderos locales de Cataluña con la distancia, las cotas por donde pasan y '
      + 'las comarcas que atraviesan. Con la predicción a la altura de cada ruta.'),
    alternates: alternatesFor('/senderisme/rutes'),
  };
}

/** Els que tothom coneix, per entrar-hi sense saber cap codi. */
const KNOWN = [
  'cf-carros-de-foc', 'cavalls-del-vent', 'cami-de-ronda', 'congost-de-mont-rebei',
  'pr-c-123-volta-al-pedraforca', 'mm-matagalls-montserrat', 'sl-c-50-a-la-mola-des-de-can-robert', 'els-7-llacs-de-colomers',
  'pr-c-208-santa-fe-turo-de-l-home-les-agudes', '1-fageda-d-en-jorda-volca-de-santa-margarida-volca-del-croscat',
  'gr-107-cami-dels-bons-homes-catalunya', 'porta-del-cel',
];

/** Quantes files ensenya el cercador abans de demanar que s'afini. */
const MAX_HITS = 60;

/** La cua d'etapa dels noms: « - E07», «. Etapa 3 : …». */
const STAGE = /(\s*[-–:.]\s*|\s+)(E|Etapa|Tram|Sector)\s*\d+\b.*$/i;

type Params = Promise<{ q?: string }>;

export default async function RutesPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const lang = await getLang();
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const { routes, source, license, demZoom } = allRoutes();
  const axes = allAxes();
  const comarques = new Map(allComarques().map((c) => [c.codi, c.nom]));

  const long = routes.filter((r) => r.network === 'nwn');
  const short = routes.filter((r) => r.network === 'rwn');
  const local = routes.filter((r) => r.network === 'lwn');
  const stages = axes.reduce((n, a) => n + a.legs.length, 0);

  const byName = (a: Route, b: Route) => a.name.localeCompare(b.name, lang);
  const zones = routeZones();
  const known = KNOWN.map((k) => routes.find((r) => r.slug === k)).filter((r) => r != null);

  // El cercador: pel nom, pel codi, pels pobles d'inici i final i per les comarques.
  const q = (params.q ?? '').trim().slice(0, 60);
  const fq = fold(q);
  const hits = fq
    ? routes
      .map((r) => {
        const ends = [r.from, r.to].filter((x): x is string => Boolean(x));
        const names = r.comarques.map((c) => comarques.get(c)).filter((n): n is string => Boolean(n));
        const score = Math.max(
          match(fq, r.name),
          r.ref ? match(fq, r.ref) : 0,
          ...ends.map((x) => Math.round(match(fq, x) * 0.8)),
          ...names.map((n) => Math.round(match(fq, comarcaName(n, lang)) * 0.6)),
        );
        return { r, score };
      })
      .filter((h) => h.score > 0)
      .sort((x, y) => y.score - x.score || byName(x.r, y.r))
      .map((h) => h.r)
    : [];
  const suggestions = [...new Set([
    ...axes.map((a) => a.ref),
    ...[...comarques.values()].map((c) => comarcaName(c, lang)),
    // Sense l'etapa: «Senda Pirenaica - E07» una vegada i no quaranta-cinc.
    ...routes.map((r) => r.name.replace(STAGE, '')),
  ])].sort((x, y) => x.localeCompare(y, lang));

  const trail = [
    { nom: t('Catalunya', 'Cataluña'), path: '/' },
    { nom: t('Muntanya', 'Montaña'), path: '/senderisme' },
    { nom: t('Itineraris', 'Rutas'), path: '/senderisme/rutes' },
  ];

  return (
    <article>
      <JsonLd data={graph(breadcrumbLd(trail, lang))} />

      <PageHero
        crumbs={trail}
        eyebrow={t('Senderisme', 'Senderismo')}
        icon="partly-cloudy-day"
        title={t('Itineraris senyalitzats', 'Rutas señalizadas')}
        lead={lang === 'es' ? (
          <>
            {int(routes.length)} rutas: los GR, los PR-C y los senderos locales más conocidos, cada una con la <strong>predicción a su
            altura</strong>: es la que decide si arriba habrá nieve o lluvia.
          </>
        ) : (
          <>
            {int(routes.length)} itineraris: els GR, els PR-C i els senders locals més coneguts, cadascun amb la <strong>predicció a la seva
            altura</strong>: és la que decideix si a dalt hi haurà neu o pluja.
          </>
        )}
        stats={[
          { label: t('Gran recorregut', 'Gran recorrido'), value: int(long.length) },
          { label: t('Petit recorregut', 'Pequeño recorrido'), value: int(short.length) },
          { label: t('Senders locals', 'Senderos locales'), value: int(local.length) },
        ]}
        note={lang === 'es' ? (
          <>
            La distancia se calcula a partir del trazado, y las cotas, del modelo de elevación de
            Copernicus. Trazados de OpenStreetMap, con licencia {license}.
          </>
        ) : (
          <>
            La distància es calcula del traçat i les cotes, del model d&apos;elevació de
            Copernicus. Traçats d&apos;OpenStreetMap, amb llicència {license}.
          </>
        )}
        aside={(
          <section className="card" aria-labelledby="h-mapa">
            <h2 id="h-mapa" className="card-label">{t('Premeu una zona', 'Pulse una zona')}</h2>
            <ZonesMap lang={lang} />
            <ul className="route-legend">
              <li className="gr">GR</li><li className="pr">PR-C</li><li className="sl">{t('Sender local', 'Sendero local')}</li>
            </ul>
          </section>
        )}
      />

      {/*
        El cercador de la pàgina, sense script, com el de /mar: el formulari
        torna aquí amb `?q=` i el servidor filtra.
      */}
      <form action="/senderisme/rutes#cerca" method="get" role="search" id="cerca" className="mar-search mt-6">
        <label htmlFor="rutes-q" className="sr-only">
          {t('Cerca un itinerari, un codi o una comarca', 'Busque una ruta, un código o una comarca')}
        </label>
        <input
          id="rutes-q"
          name="q"
          type="search"
          defaultValue={q}
          list="rutes-noms"
          placeholder={t('Cerca un itinerari, un codi (GR 11) o una comarca', 'Busque una ruta, un código (GR 11) o una comarca')}
          autoComplete="off"
        />
        <button type="submit">{t('Cerca', 'Buscar')}</button>
        <datalist id="rutes-noms">
          {suggestions.map((n) => <option key={n} value={n} />)}
        </datalist>
      </form>

      {q && (
        <section className="mb-6" aria-label={t(`Resultats per ${q}`, `Resultados para ${q}`)}>
          <p className="card-label">
            {lang === 'es'
              ? hits.length > 0
                ? `${hits.length === 1 ? 'Una ruta' : `${int(hits.length)} rutas`} para «${q}»`
                : `Ninguna ruta se llama «${q}» ni pasa por una comarca que se llame así`
              : hits.length > 0
                ? `${hits.length === 1 ? 'Un itinerari' : `${int(hits.length)} itineraris`} per «${q}»`
                : `Cap itinerari no es diu «${q}» ni passa per una comarca que es digui així`}
          </p>
          {hits.length > 0 && (
            <div>
              <RouteCards routes={hits.slice(0, MAX_HITS)} />
              {hits.length > MAX_HITS && (
                <p className="source">
                  {lang === 'es' ? (
                    <>
                      Hay {int(hits.length - MAX_HITS)} más. Afine la búsqueda: el nombre o el
                      código completo encuentran la ruta enseguida.
                    </>
                  ) : (
                    <>
                      N&apos;hi ha {int(hits.length - MAX_HITS)} més. Afineu la cerca: el nom o el
                      codi sencer troben l&apos;itinerari de seguida.
                    </>
                  )}
                </p>
              )}
            </div>
          )}
          <p className="card-foot"><Link href="/senderisme/rutes">{t('Tots els itineraris ›', 'Todas las rutas ›')}</Link></p>
        </section>
      )}

      <Section id="zones" title={t('Per zones', 'Por zonas')}>
        <ul className="card-grid cols-4">
          {zones.map((z) => {
            const top = Math.max(...z.routes.map((r) => r.maxM ?? 0));
            return (
              <li key={z.slug}>
                <Link href={`/senderisme/rutes/zona/${z.slug}`} className="card h-full">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-[17px] font-semibold leading-snug">{zoneLabel(z.name, lang)}</span>
                    <span className="tnum shrink-0 text-lg font-semibold">{int(z.routes.length)}</span>
                  </span>
                  <span className="mt-1 block text-[13px] leading-snug text-[var(--muted)]">
                    {t(`Fins a ${int(top)} m`, `Hasta ${int(top)} m`)} · {int(z.routes.reduce((n, r) => n + r.km, 0))} km
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section id="coneguts" title={t('Alguns dels més coneguts', 'Algunas de las más conocidas')}>
        <RouteCards routes={known} />
      </Section>

      {/*
        Els eixos, abans de la cerca.

        Un GR llarg a OSM són moltes relacions amb el mateix codi —el GR 92 en
        són 33— i a la llista de sota surten com trenta-tres files seguides que
        no diuen que siguin la mateixa cosa. Qui busca «GR 92» busca l'eix, no
        l'etapa 17.
      */}
      {axes.length > 0 && (
        <Section id="eixos" title={t('Per codi, de punta a punta', 'Por código, de punta a punta')}>
          <ul className="card-grid cols-4">
            {axes.map((a) => (
              <li key={a.slug}>
                <Link href={`/senderisme/rutes/eix/${a.slug}`} className="card h-full">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-lg font-semibold">{a.ref}</span>
                    <span className="tnum shrink-0 text-lg font-semibold">
                      {num(a.km, 0)}<small className="ml-1 text-sm font-medium text-[var(--muted)]">km</small>
                    </span>
                  </span>
                  <span className="mt-1 block text-[13px] leading-snug text-[var(--muted)]">
                    {a.legs.length} {t('etapes', 'etapas')}
                    {a.legs[0].from && (lang === 'es'
                      ? ` · desde ${placeName(a.legs[0].from, lang)}`
                      : ` · des ${deName(a.legs[0].from)}`)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="source measure">
            {lang === 'es' ? (
              <>
                {int(stages)} de las rutas son etapas de un recorrido más largo. En la
                página de cada eje van seguidas y en el orden en que se caminan.
              </>
            ) : (
              <>
                {int(stages)} dels itineraris són etapes d&apos;un recorregut més llarg. A la
                pàgina de cada eix van seguides i en ordre de caminar-les.
              </>
            )}
          </p>
        </Section>
      )}

      {lang === 'es' ? (
        <p className="source mt-6">
          Trazados de{' '}
          <External href="https://www.openstreetmap.org/copyright" className="text-[var(--ink-2)]">
            {source} y sus colaboradores
          </External>
          , con licencia {license}. Las cotas se calculan a partir del modelo de elevación de
          Copernicus en el zoom {demZoom}.
        </p>
      ) : (
        <p className="source mt-6">
          Traçats de{' '}
          <External href="https://www.openstreetmap.org/copyright" className="text-[var(--ink-2)]">
            {source} i els seus col·laboradors
          </External>
          , amb llicència {license}. Les cotes es calculen del model d&apos;elevació de
          Copernicus al zoom {demZoom}.
        </p>
      )}

      <div className="folds">
        <Fold
          title={t('Com es llegeix això', 'Cómo se lee esto')}
          summary={t('La distància, les cotes i el desnivell', 'La distancia, las cotas y el desnivel')}
        >
          {lang === 'es' ? (
            <div className="card prose">
              <p>
                La distancia se calcula a partir del trazado, no de la etiqueta de OpenStreetMap,
                que la teclea quien mapea y a menudo es un número redondo. Las cotas salen de un modelo
                de elevación con un píxel de 57 m: un collado estrecho puede quedar unos metros por
                debajo de lo que es.
              </p>
              <p>
                El desnivel acumulado solo sale cuando OpenStreetMap lo indica: calculado con un
                modelo de 57 m saldría corto.
              </p>
              <p>
                Las marcas de pintura y el mantenimiento son de las entidades excursionistas, y
                el trazado puede cambiar. Antes de salir, consulte la ficha oficial de
                la ruta cuando la hay.
              </p>
            </div>
          ) : (
          <div className="card prose">
            <p>
              La distància es calcula del traçat, no de l&apos;etiqueta d&apos;OpenStreetMap,
              que la tecleja qui mapa i sovint és rodona. Les cotes surten d&apos;un model
              d&apos;elevació amb un píxel de 57 m: un coll estret pot quedar uns metres per
              sota del que és.
            </p>
            <p>
              El desnivell acumulat només surt quan OpenStreetMap el porta: calculat amb un
              model de 57 m sortiria curt.
            </p>
            <p>
              Les marques de pintura i el manteniment són de les entitats excursionistes, i
              el traçat pot canviar. Abans de sortir, consulteu la fitxa oficial de
              l&apos;itinerari quan n&apos;hi ha.
            </p>
          </div>
          )}
        </Fold>
      </div>
    </article>
  );
}
