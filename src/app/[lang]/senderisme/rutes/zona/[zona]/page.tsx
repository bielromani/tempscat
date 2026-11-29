import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { JsonLd, breadcrumbLd, graph } from '@/components/JsonLd';
import Link from '@/components/Link';
import { PageHero, Section } from '@/components/PageHero';
import { RouteCards } from '@/components/RouteCards';
import { RoutesMap } from '@/components/RoutesMap';
import { int, num } from '@/lib/format';
import { getLang } from '@/lib/i18n';
import { tr } from '@/lib/lang';
import { allRoutes, routeHours, type Route } from '@/lib/routes';
import { routeZone, routeZones } from '@/lib/routes-mini';
import { alternatesFor } from '@/lib/site';
import { zoneLabel } from '@/lib/zones';
import { External } from '@/components/External';

/**
 * Els itineraris d'una zona: el mapa amb tots els traçats i una targeta per
 * cadascun, amb el perfil. Es filtra amb un formulari i no amb enllaços, que
 * per a un robot serien centenars d'adreces amb el mateix.
 */
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ zona: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { zona } = await params;
  const lang = await getLang();
  const z = routeZone(zona);
  if (!z) return { title: tr(lang, 'Zona no trobada', 'Zona no encontrada') };
  const label = zoneLabel(z.name, lang);
  return {
    title: tr(lang, `Rutes de senderisme: ${label}`, `Rutas de senderismo: ${label}`),
    description: tr(lang,
      `${z.routes.length} itineraris senyalitzats (${label}): GR, PR-C i senders locals, amb el mapa, el perfil d'altures i el temps a cada cota.`,
      `${z.routes.length} rutas señalizadas (${label}): GR, PR-C y senderos locales, con el mapa, el perfil de altitudes y el tiempo a cada cota.`),
    alternates: alternatesFor(`/senderisme/rutes/zona/${z.slug}`),
  };
}

const LENGTHS: Record<string, [number, number]> = { curta: [0, 8], mitjana: [8, 16], llarga: [16, 1e9] };
const SORTS: Record<string, (a: Route, b: Route) => number> = {
  curt: (a, b) => a.km - b.km,
  alt: (a, b) => (b.maxM ?? 0) - (a.maxM ?? 0),
  temps: (a, b) => routeHours(a) - routeHours(b),
};

export default async function ZonaPage({ params, searchParams }: Props) {
  const { zona } = await params;
  const lang = await getLang();
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const z = routeZone(zona);
  if (!z) notFound();
  const { source, license } = allRoutes();
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === 'string' ? sp[k] as string : '');
  const len = LENGTHS[one('llargada')] ? one('llargada') : '';
  const net = ['nwn', 'rwn', 'lwn'].includes(one('tipus')) ? one('tipus') : '';
  const sort = SORTS[one('ordre')] ? one('ordre') : '';
  const loop = one('circular') === '1';

  let list = z.routes.filter((r) => (!len || (r.km >= LENGTHS[len][0] && r.km < LENGTHS[len][1]))
    && (!net || r.network === net) && (!loop || r.roundtrip));
  if (sort) list = [...list].sort(SORTS[sort]);

  const label = zoneLabel(z.name, lang);
  const trail = [
    { nom: t('Catalunya', 'Cataluña'), path: '/' },
    { nom: t('Muntanya', 'Montaña'), path: '/senderisme' },
    { nom: t('Itineraris', 'Rutas'), path: '/senderisme/rutes' },
    { nom: label, path: `/senderisme/rutes/zona/${z.slug}` },
  ];
  const top = z.routes.reduce((a, b) => ((b.maxM ?? 0) > (a.maxM ?? 0) ? b : a));
  const select = 'rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-[15px] text-[var(--ink)]';
  const n = (k: string) => int(z.routes.filter((r) => r.network === k).length);

  return (
    <article>
      <JsonLd data={graph(breadcrumbLd(trail, lang))} />
      <PageHero
        crumbs={trail}
        eyebrow={t('Itineraris', 'Rutas')}
        icon="sunrise"
        title={label}
        lead={t(
          `${int(z.routes.length)} itineraris senyalitzats hi comencen. Premeu-ne un al mapa, o trieu-lo pel perfil.`,
          `Aquí empiezan ${int(z.routes.length)} rutas señalizadas. Pulse una en el mapa, o elíjala por su perfil.`,
        )}
        stats={[
          { label: t('Itineraris', 'Rutas'), value: int(z.routes.length) },
          { label: t('Quilòmetres', 'Kilómetros'), value: int(z.routes.reduce((s, r) => s + r.km, 0)), unit: 'km' },
          { label: t('El punt més alt', 'El punto más alto'), value: int(top.maxM ?? 0), unit: 'm', sub: top.name },
        ]}
        aside={(
          <section className="card" aria-labelledby="h-mapa">
            <h2 id="h-mapa" className="card-label">{t('El mapa', 'El mapa')}</h2>
            <RoutesMap
              routes={z.routes}
              box={z.box}
              codes={z.codes}
              label={t(`Mapa dels itineraris de la zona ${label}`, `Mapa de las rutas de la zona ${label}`)}
            />
            <ul className="route-legend">
              <li className="gr">{t('Gran recorregut', 'Gran recorrido')} · {n('nwn')}</li>
              <li className="pr">{t('Petit recorregut', 'Pequeño recorrido')} · {n('rwn')}</li>
              <li className="sl">{t('Sender local', 'Sendero local')} · {n('lwn')}</li>
            </ul>
          </section>
        )}
      />

      <Section id="llista" title={t('Trieu-ne un', 'Elija una')}>
        <form action={`/senderisme/rutes/zona/${z.slug}#llista`} method="get" className="card mb-4 flex flex-wrap items-end gap-3 text-[14px] text-[var(--ink-2)]">
          <label>
            <span className="mb-1 block">{t('Llargada', 'Longitud')}</span>
            <select name="llargada" defaultValue={len} className={select}>
              <option value="">{t('Totes', 'Todas')}</option>
              <option value="curta">{t('Menys de 8 km', 'Menos de 8 km')}</option>
              <option value="mitjana">{t('De 8 a 16 km', 'De 8 a 16 km')}</option>
              <option value="llarga">{t('Més de 16 km', 'Más de 16 km')}</option>
            </select>
          </label>
          <label>
            <span className="mb-1 block">{t('Tipus', 'Tipo')}</span>
            <select name="tipus" defaultValue={net} className={select}>
              <option value="">{t('Tots', 'Todos')}</option>
              <option value="nwn">GR</option>
              <option value="rwn">PR-C</option>
              <option value="lwn">{t('Sender local', 'Sendero local')}</option>
            </select>
          </label>
          <label>
            <span className="mb-1 block">{t('Ordre', 'Orden')}</span>
            <select name="ordre" defaultValue={sort} className={select}>
              <option value="">{t('Pel nom', 'Por nombre')}</option>
              <option value="curt">{t('El més curt', 'La más corta')}</option>
              <option value="temps">{t('El de menys hores', 'La de menos horas')}</option>
              <option value="alt">{t('El que puja més amunt', 'La que sube más arriba')}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 py-2.5">
            <input type="checkbox" name="circular" value="1" defaultChecked={loop} className="size-5" />
            {t('Només circulars', 'Solo circulares')}
          </label>
          <button type="submit" className="rounded-xl bg-[var(--accent)] px-4 py-2 text-[15px] font-semibold text-[#0b1220]">{t('Mostra', 'Mostrar')}</button>
        </form>

        {list.length < z.routes.length && (
          <p className="card-label">
            {t(`${int(list.length)} de ${int(z.routes.length)} itineraris`, `${int(list.length)} de ${int(z.routes.length)} rutas`)}
            {' · '}<Link href={`/senderisme/rutes/zona/${z.slug}#llista`}>{t('Treure el filtre', 'Quitar el filtro')}</Link>
          </p>
        )}
        <RouteCards routes={list} />
        {list.length > 0 && (
          <p className="source measure">
            {t(
              `A cada targeta, el perfil —estirat cap amunt—, la distància, el desnivell quan consta, el temps a peu i el punt més alt. Traçats d'`,
              'En cada tarjeta, el perfil —estirado hacia arriba—, la distancia, el desnivel cuando consta, el tiempo a pie y el punto más alto. Trazados de ',
            )}
            <External href="https://www.openstreetmap.org/copyright" className="text-[var(--ink-2)]">
              {t(`${source} i els seus col·laboradors`, `${source} y sus colaboradores`)}
            </External>, {t('amb llicència', 'con licencia')} {license}.
          </p>
        )}
      </Section>

      <Section id="zones" title={t('Les altres zones', 'Las otras zonas')} action={{ href: '/senderisme/rutes', label: t('Tots els itineraris', 'Todas las rutas') }}>
        <ul className="chips">
          {routeZones().filter((o) => o.slug !== z.slug).map((o) => (
            <li key={o.slug}><Link href={`/senderisme/rutes/zona/${o.slug}`}>{zoneLabel(o.name, lang)} <span>{num(o.routes.length, 0)}</span></Link></li>
          ))}
        </ul>
      </Section>
    </article>
  );
}
