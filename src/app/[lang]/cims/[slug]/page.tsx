import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AltitudeWeather } from '@/components/AltitudeWeather';
import { CimMap } from '@/components/CimMap';
import { CimPanorama } from '@/components/CimPanorama';
import { CimSilhouette } from '@/components/CimSilhouette';
import { External } from '@/components/External';
import { JsonLd, breadcrumbLd, graph } from '@/components/JsonLd';
import Link from '@/components/Link';
import { PageHero, Section } from '@/components/PageHero';
import { WarningBanner } from '@/components/WarningBanner';
import { allCims, cimBySlug, cimsNear, siluetaOf } from '@/lib/cims';
import { aName, comarcaName, deComarca, deName, int, num, placeName } from '@/lib/format';
import { mapOutline } from '@/lib/map';
import { getLang } from '@/lib/i18n';
import { tr } from '@/lib/lang';
import { refApart, routeBySlug } from '@/lib/routes';
import { alternatesFor } from '@/lib/site';
import { allComarques, locationById } from '@/lib/territory';
import { groupWarnings, warningsFor } from '@/lib/weather';

/**
 * El temps en un cim.
 *
 * La temperatura és la del cim; la pluja, el cel i el vent són els del lloc de
 * la predicció, que és a baix, i la pàgina ho diu a cada bloc. El butlletí
 * d'allaus no es publica mai: s'hi enllaça. Un de caducat és perillós.
 */
export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const lang = await getLang();
  const cim = cimBySlug(slug);
  if (!cim) return { title: tr(lang, 'Cim no trobat', 'Cima no encontrada') };
  return {
    title: tr(lang, `El temps ${aName(cim.full)} (${int(cim.alt)} m)`, `El tiempo en ${cim.full} (${int(cim.alt)} m)`),
    description: tr(lang,
      `El temps ${aName(cim.full)}, a ${int(cim.alt)} m: la temperatura d'ara i hora a hora a dalt, la cota de neu, la pluja i el vent dels pròxims set dies.`,
      `El tiempo en ${cim.full}, a ${int(cim.alt)} m: la temperatura de ahora y hora a hora arriba, la cota de nieve, la lluvia y el viento de los próximos siete días.`),
    alternates: alternatesFor(`/cims/${cim.slug}`),
  };
}

/** Per sobre d'aquí, a l'hivern, el perill d'allaus compta. */
const AVALANCHE_M = 1800;

export default async function CimPage({ params }: Params) {
  const { slug } = await params;
  const lang = await getLang();
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const cim = cimBySlug(slug);
  if (!cim) notFound();
  const base = locationById(cim.zone);
  if (!base) notFound();

  const comarca = allComarques().find((c) => c.codi === cim.comarca);
  const warnings = groupWarnings(await warningsFor(base));
  const routes = cim.routes.map((s) => routeBySlug(s)).filter((r) => r != null);
  const near = cimsNear(cim);
  const silueta = siluetaOf(cim.slug);
  const name = placeName(cim.nom, lang);

  const trail = [
    { nom: t('Catalunya', 'Cataluña'), path: '/' },
    { nom: t('Cims', 'Cimas'), path: '/cims' },
    { nom: name, path: `/cims/${cim.slug}` },
  ];

  return (
    <article>
      <JsonLd data={graph(
        {
          '@type': 'Place',
          name,
          containedInPlace: comarca && { '@type': 'AdministrativeArea', name: comarca.nom },
          geo: { '@type': 'GeoCoordinates', latitude: cim.lat, longitude: cim.lon, elevation: cim.alt },
        },
        breadcrumbLd(trail, lang),
      )} />

      <PageHero
        crumbs={trail}
        eyebrow={comarca ? comarcaName(comarca.nom, lang) : undefined}
        icon="partly-cloudy-day"
        aside={(
          <section className="card" aria-labelledby="h-mapa">
            <h2 id="h-mapa" className="card-label">{t('On és', 'Dónde está')}</h2>
            <CimMap cim={cim} others={allCims().filter((c) => c.slug !== cim.slug)} projection={mapOutline().projection} lang={lang} />
          </section>
        )}
        title={t(`El temps ${aName(cim.full)}`, `El tiempo en ${cim.full}`)}
        lead={lang === 'es' ? (
          <>
            A <strong>{int(cim.alt)} m</strong>{comarca && <>, en la comarca {deComarca(comarca.nom, lang)}</>}. La
            temperatura es la de la cima; la lluvia y el viento, los de{' '}
            <Link href={base.path}>{placeName(base.nom, lang)}</Link>, a {int(base.altitud ?? 0)} m, que es el lugar
            con predicción más próximo.
          </>
        ) : (
          <>
            A <strong>{int(cim.alt)} m</strong>{comarca && <>, a la comarca {deComarca(comarca.nom)}</>}. La
            temperatura és la del cim; la pluja i el vent, els
            {' '}<Link href={base.path}>{deName(base.nom)}</Link>, a {int(base.altitud ?? 0)} m, que és el lloc
            amb predicció més proper.
          </>
        )}
      />

      {warnings.length > 0 && <WarningBanner warnings={warnings} lang={lang} />}

      {silueta && <CimPanorama cim={cim} s={silueta} base={base} lang={lang} />}

      <AltitudeWeather base={base} altM={cim.alt} lang={lang} />

      <p className="source measure">
        {lang === 'es' ? (
          <>
            En la cima el viento es más fuerte que abajo, y con él la sensación de frío. Antes de
            salir, consulte también{' '}
            {cim.alt >= AVALANCHE_M
              ? <External href="https://www.icgc.cat/ca/Ciutada/Explora-Catalunya/Allaus">el boletín de peligro de aludes del ICGC</External>
              : <Link href="/avisos">los avisos oficiales</Link>}.
          </>
        ) : (
          <>
            Al cim el vent és més fort que a baix, i amb ell la sensació de fred. Abans de sortir,
            consulteu també{' '}
            {cim.alt >= AVALANCHE_M
              ? <External href="https://www.icgc.cat/ca/Ciutada/Explora-Catalunya/Allaus">el butlletí de perill d&apos;allaus de l&apos;ICGC</External>
              : <Link href="/avisos">els avisos oficials</Link>}.
          </>
        )}
      </p>

      {routes.length > 0 && (
        <Section id="itineraris" title={t('Itineraris que hi passen', 'Rutas que pasan por aquí')}>
          <div className="card">
            <ul className="rows">
              {routes.map((r) => (
                <li key={r.slug}>
                  <Link href={`/senderisme/rutes/${r.slug}`}>{[refApart(r), r.name].filter(Boolean).join(' · ')}</Link>
                  <span className="tnum shrink-0 whitespace-nowrap">{num(r.km, 1)} km</span>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      )}

      {near.length > 0 && (
        <Section id="propers" title={t('Cims propers', 'Cimas próximas')} action={{ href: '/cims', label: t('Tots els cims', 'Todas las cimas') }}>
          <ul className="peak-grid">
            {near.map(({ cim: c, km }) => {
              const sil = siluetaOf(c.slug);
              return (
                <li key={c.slug}>
                  <Link href={`/cims/${c.slug}`} className="card peak-card">
                    {sil && <CimSilhouette s={sil} alt={c.alt} />}
                    <span><b>{placeName(c.nom, lang)}</b><small>{int(c.alt)} m · a {num(km, 1)} km</small></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <p className="source mt-6">
        {t('Nom, altitud i coordenades de ', 'Nombre, altitud y coordenadas de ')}
        <External href={`https://www.wikidata.org/wiki/${cim.qid}`}>Wikidata</External> (CC0).
      </p>
    </article>
  );
}
