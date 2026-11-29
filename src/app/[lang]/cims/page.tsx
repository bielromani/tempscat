import type { Metadata } from 'next';
import { External } from '@/components/External';
import { JsonLd, breadcrumbLd, graph } from '@/components/JsonLd';
import Link from '@/components/Link';
import { PageHero } from '@/components/PageHero';
import { PointsMap } from '@/components/PointsMap';
import { allCims } from '@/lib/cims';
import { comarcaName, int, placeName } from '@/lib/format';
import { getLang } from '@/lib/i18n';
import { tr } from '@/lib/lang';
import { mapOutline } from '@/lib/map';
import { alternatesFor } from '@/lib/site';
import { allComarques } from '@/lib/territory';
import { AMBITS, anchorSlug, groupByZone, zoneLabel } from '@/lib/zones';

/** Els cims, per zones. Sense cap temperatura: serien les 43 comarques de predicció en una pàgina. */
export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLang();
  return {
    title: tr(lang, 'El temps als cims de Catalunya', 'El tiempo en las cimas de Cataluña'),
    description: tr(lang,
      'El temps a la Pica d’Estats, el Puigmal, el Pedraforca, el Matagalls i la resta de cims de Catalunya: la temperatura a dalt, la cota de neu i la pluja.',
      'El tiempo en la Pica d’Estats, el Puigmal, el Pedraforca, el Matagalls y las demás cimas de Cataluña: la temperatura arriba, la cota de nieve y la lluvia.'),
    alternates: alternatesFor('/cims'),
  };
}

export default async function CimsPage() {
  const lang = await getLang();
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const cims = allCims();
  const comarques = new Map(allComarques().map((c) => [c.codi, c.nom]));
  const zones = groupByZone(AMBITS, cims, (c) => comarques.get(c.comarca));
  const outline = mapOutline();
  const trail = [
    { nom: t('Catalunya', 'Cataluña'), path: '/' },
    { nom: t('Muntanya', 'Montaña'), path: '/senderisme' },
    { nom: t('Cims', 'Cimas'), path: '/cims' },
  ];

  return (
    <article>
      <JsonLd data={graph(breadcrumbLd(trail, lang))} />
      <PageHero
        crumbs={trail}
        eyebrow={t('Muntanya', 'Montaña')}
        icon="partly-cloudy-day"
        title={t('El temps als cims', 'El tiempo en las cimas')}
        lead={t(
          'La temperatura a dalt de cada cim, hora a hora, amb la cota de neu i la pluja: no és el temps del poble de baix.',
          'La temperatura en lo alto de cada cima, hora a hora, con la cota de nieve y la lluvia: no es el tiempo del pueblo de abajo.',
        )}
        stats={[
          { label: t('Cims', 'Cimas'), value: int(cims.length) },
          { label: t('De més de 2.500 m', 'De más de 2.500 m'), value: int(cims.filter((c) => c.alt >= 2500).length) },
          { label: t('El més alt', 'La más alta'), value: int(cims[0].alt), unit: 'm', sub: placeName(cims[0].nom, lang) },
        ]}
        aside={(
          <PointsMap
            scale={2}
            outline={outline.features}
            projection={outline.projection}
            width={outline.width}
            height={outline.height}
            values={false}
            ariaLabel={t('Mapa de Catalunya amb els cims', 'Mapa de Cataluña con las cimas')}
            points={cims.map((c) => ({
              key: c.slug,
              lat: c.lat,
              lon: c.lon,
              r: 1.5 + c.alt / 1000,
              fill: 'oklch(84% 0.07 230)',
              tip: `${placeName(c.nom, lang)}, ${int(c.alt)} m`,
            }))}
          />
        )}
      />

      <nav aria-label={t('Zones', 'Zonas')} className="mb-2 mt-8">
        <ul className="chips">
          {zones.map(([z, list]) => (
            <li key={z}><a href={`#zona-${anchorSlug(z)}`}>{zoneLabel(z, lang)} <span>{list.length}</span></a></li>
          ))}
        </ul>
      </nav>

      {zones.map(([z, list]) => (
        <section key={z} id={`zona-${anchorSlug(z)}`} className="section scroll-mt-4" aria-labelledby={`h-${anchorSlug(z)}`}>
          <h2 id={`h-${anchorSlug(z)}`} className="card-title mb-3">{zoneLabel(z, lang)}</h2>
          <div className="card">
            <ul className="rows rows-cols" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 17rem), 1fr))' }}>
              {list.map((c) => (
                <li key={c.slug}>
                  <Link href={`/cims/${c.slug}`} className="min-w-0">
                    <span className="row-title">{placeName(c.nom, lang)}</span>
                    <span className="row-sub">{comarcaName(comarques.get(c.comarca) ?? '', lang)}</span>
                  </Link>
                  <span className="tnum shrink-0 font-semibold">{int(c.alt)} m</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}

      <p className="source mt-6">
        {t('Noms, altituds i coordenades de ', 'Nombres, altitudes y coordenadas de ')}
        <External href="https://www.wikidata.org/">Wikidata</External> (CC0).
      </p>
    </article>
  );
}
