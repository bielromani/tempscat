import type { Metadata } from 'next';
import { CimSilhouette } from '@/components/CimSilhouette';
import { External } from '@/components/External';
import { JsonLd, breadcrumbLd, graph } from '@/components/JsonLd';
import Link from '@/components/Link';
import { PageHero } from '@/components/PageHero';
import { allCims, siluetaOf } from '@/lib/cims';
import { comarcaName, int, placeName } from '@/lib/format';
import { getLang } from '@/lib/i18n';
import { tr } from '@/lib/lang';
import { mapOutline } from '@/lib/map';
import { projectToMap } from '@/lib/mercator';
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
      />

      <section className="card mt-6" aria-labelledby="h-mapa">
        <h2 id="h-mapa" className="card-label">{t('El mapa dels cims', 'El mapa de las cimas')}</h2>
        <div className="scroll-x">
          <div className="peak-map">
            <svg viewBox={`0 0 ${outline.width} ${outline.height}`} aria-hidden="true">
              {outline.features.map((f) => (
                <path key={f.code} d={f.d} fill="var(--land)" stroke="var(--line)" strokeLinejoin="round" />
              ))}
            </svg>
            {cims.map((c) => {
              const [x, y] = projectToMap(c.lon, c.lat, outline.projection);
              return (
                <Link
                  key={c.slug}
                  href={`/cims/${c.slug}`}
                  data-h={c.alt >= 2500 ? 1 : c.alt >= 1500 ? 2 : 3}
                  style={{ left: `${((x / outline.width) * 100).toFixed(1)}%`, top: `${((y / outline.height) * 100).toFixed(1)}%` }}
                >
                  <i />
                  <span>{placeName(c.nom, lang)} · {int(c.alt)} m</span>
                </Link>
              );
            })}
          </div>
        </div>
        <p className="source">
          {t(
            'Premeu un punt per veure el temps d’aquell cim. Blanc, 2.500 m o més; blau, de 1.500 a 2.500; verd, més baixos.',
            'Pulse un punto para ver el tiempo de esa cima. Blanco, 2.500 m o más; azul, de 1.500 a 2.500; verde, más bajas.',
          )}
        </p>
      </section>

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
          <ul className="peak-grid">
            {list.map((c) => {
              const sil = siluetaOf(c.slug);
              return (
                <li key={c.slug}>
                  <Link href={`/cims/${c.slug}`} className="card peak-card">
                    {sil && <CimSilhouette s={sil} alt={c.alt} />}
                    <span>
                      <b>{placeName(c.nom, lang)}</b>
                      <small>{int(c.alt)} m · {comarcaName(comarques.get(c.comarca) ?? '', lang)}</small>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <p className="source mt-6">
        {t('Noms, altituds i coordenades de ', 'Nombres, altitudes y coordenadas de ')}
        <External href="https://www.wikidata.org/">Wikidata</External> (CC0).
      </p>
    </article>
  );
}
