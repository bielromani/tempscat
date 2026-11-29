import type { Metadata } from 'next';
import Link from '@/components/Link';
import { notFound } from 'next/navigation';
import { axisBySlug, networkLabel, routeHours, variantsOf } from '@/lib/routes';
import { allComarques } from '@/lib/territory';
import { mapOutline } from '@/lib/map';
import { PointsMap } from '@/components/PointsMap';
import { aName, comarcaName, deComarca, deName, int, num, placeName, capFirst, relativeDay, temp } from '@/lib/format';
import { JsonLd, breadcrumbLd, graph } from '@/components/JsonLd';
import { PageHero, Section } from '@/components/PageHero';
import { getLang } from '@/lib/i18n';
import { tr } from '@/lib/lang';
import { WeatherIcon } from '@/components/WeatherIcon';
import { daySpan } from '@/lib/route-walk';
import { planDays, zoneFor } from '@/lib/route-weather';
import { localToday } from '@/lib/weather';
import { msToKmh } from '@/lib/variables';
import { temperatureColor, temperatureInk } from '@/lib/scales';
import { alternatesFor } from '@/lib/site';

/**
 * Un eix sencer: el GR amb totes les seves etapes, en ordre de caminar-lo.
 *
 * ## Per què existeix aquesta pàgina
 *
 * Perquè a OpenStreetMap un GR llarg **no és una relació**: són trenta-tres,
 * una per etapa, i totes amb el mateix codi. Fins ara cada una era una fitxa
 * solta, així que qui buscava «GR 92» —que és com se'n parla— es trobava
 * trenta-tres pàgines que no es coneixien entre elles: ni quina va abans, ni
 * quantes n'hi ha, ni quants quilòmetres fa el conjunt. Són **209 dels 683
 * itineraris**, o sigui que no és cap cas de vora.
 *
 * L'ordre no se l'inventa la pàgina: el calcula el build encadenant el final
 * d'una etapa amb el principi de la següent.
 *
 * ## El mapa és de punts d'inici, i no del traçat
 *
 * Dibuixar les 33 etapes voldria dir baixar-ne les 33 geometries —cinc megues
 * per a un dibuix de set-cents píxels— quan el que aquesta pàgina ha de
 * contestar és «per on va, a grans trets». El traçat de debò és a la fitxa de
 * cada etapa, que és on es mira abans de sortir.
 */

// Porta la predicció de cada etapa: vegeu `LIVE_PAGES` a `next.config.ts`.
export const dynamic = 'force-dynamic';

export async function generateMetadata(
  { params }: { params: Promise<{ ref: string }> },
): Promise<Metadata> {
  const axis = axisBySlug((await params).ref);
  if (!axis) return {};
  const lang = await getLang();
  const title = tr(lang,
    `${axis.ref}: les ${axis.legs.length} etapes, ${num(axis.km, 0)} km`,
    `${axis.ref}: las ${axis.legs.length} etapas, ${num(axis.km, 0)} km`);
  return {
    title,
    description: tr(lang,
      `Les ${axis.legs.length} etapes del ${axis.ref} en ordre, amb la distància `
      + `de cada una, les cotes i les comarques que travessa. ${num(axis.km, 0)} km en total.`,
      `Las ${axis.legs.length} etapas del ${axis.ref} en orden, con la distancia `
      + `de cada una, las cotas y las comarcas que atraviesa. ${num(axis.km, 0)} km en total.`),
    alternates: alternatesFor(`/senderisme/rutes/eix/${axis.slug}`),
  };
}

function capital(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default async function EixPage({ params, searchParams }: {
  params: Promise<{ ref: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const axis = axisBySlug((await params).ref);
  if (!axis) notFound();
  const lang = await getLang();
  const t = (ca: string, es: string) => tr(lang, ca, es);

  const comarques = new Map(allComarques().map((c) => [c.codi, c.nom]));
  const geo = mapOutline();
  const hours = axis.legs.reduce((s, r) => s + routeHours(r), 0);
  /*
   * Les variants pengen del codi, no de cap etapa concreta: «GR 92.1» és una
   * variant del GR 92 sencer. Van aquí i un sol cop — posant-les a la fitxa
   * de cada etapa sortirien trenta-tres vegades les mateixes cinc.
   */
  const variants = variantsOf(axis.ref);

  /*
   * El dia de cada etapa, al seu punt més alt i al més baix. La predicció és la
   * del lloc on comença; la fitxa de l'etapa la dona punt per punt.
   */
  const days = planDays();
  const asked = (await searchParams).dia;
  const day = typeof asked === 'string' && days.includes(asked) ? asked : days[new Date().getUTCHours() >= 10 ? 1 : 0];
  const today = localToday();
  const weather = new Map(await Promise.all(axis.legs.map(async (r) => {
    const z = r.nearest && r.minM != null && r.maxM != null ? await zoneFor(r.nearest.id) : null;
    return [r.slug, z ? daySpan(z, z, r.minM!, r.maxM!, day) : null] as const;
  })));
  const pill = (v: number | null) => v != null && (
    <span className="temp-pill" style={{ background: temperatureColor(v), color: temperatureInk(v) }}>{temp(v, 0)}</span>
  );

  const first = axis.legs[0];
  const last = axis.legs[axis.legs.length - 1];
  const trail = [
    { nom: t('Catalunya', 'Cataluña'), path: '/' },
    { nom: t('Muntanya', 'Montaña'), path: '/senderisme' },
    { nom: t('Itineraris', 'Rutas'), path: '/senderisme/rutes' },
    { nom: axis.ref, path: `/senderisme/rutes/eix/${axis.slug}` },
  ];

  // Els topònims passen per `deName` i `aName`: «de el Cortalet» és la falta
  // que surt escrivint la preposició a mà. En castellà, `aName` dona «en X», que
  // aquí no serveix: és «de X a Y».
  const ends = lang === 'es'
    ? `${capital(deName(first.from ?? first.name, lang))} a ${placeName(last.to ?? last.name, lang)}`
    : `${capital(deName(first.from ?? first.name))} ${aName(last.to ?? last.name)}`;
  const network = networkLabel(first.network, lang);

  return (
    <article>
      <JsonLd data={graph(breadcrumbLd(trail, lang))} />

      <PageHero
        crumbs={trail}
        eyebrow={lang === 'es'
          ? (first.network === 'nwn' || first.network === 'rwn' ? `Ruta de ${network}` : 'Ruta señalizada')
          : `Itinerari de ${networkLabel(first.network)}`}
        icon="partly-cloudy-day"
        title={axis.ref}
        lead={lang === 'es' ? (
          <>
            {ends}
            {axis.minM != null && axis.maxM != null && (
              <>, de los <span className="tnum">{int(axis.minM)}</span> a los{' '}
              <span className="tnum">{int(axis.maxM)} m</span></>
            )}.
          </>
        ) : (
          <>
            {ends}
            {axis.minM != null && axis.maxM != null && (
              <>, dels <span className="tnum">{int(axis.minM)}</span> als{' '}
              <span className="tnum">{int(axis.maxM)} m</span></>
            )}.
          </>
        )}
        stats={[
          {
            label: t('Etapes', 'Etapas'), value: int(axis.legs.length),
            sub: lang === 'es'
              ? axis.breaks > 0
                ? `la serie se rompe ${axis.breaks === 1 ? 'una vez' : `${axis.breaks} veces`}`
                : 'todas encadenadas'
              : axis.breaks > 0
                ? `la sèrie es trenca ${axis.breaks === 1 ? 'un cop' : `${axis.breaks} cops`}`
                : 'totes encadenades',
          },
          { label: t('Distància', 'Distancia'), value: num(axis.km, 1), unit: 'km' },
          /*
            Arrodonit a l'hora, i no a set minuts.

            `hoursText` dona «128 h 53 min», que en una etapa de vint
            quilòmetres és una xifra i en la suma de trenta-tres és una
            precisió que la regla de Naismith no té. Qui mira un eix sencer
            vol l'ordre de magnitud.
          */
          {
            label: t('A peu', 'A pie'), value: int(Math.round(hours)), unit: 'h',
            sub: t('sumant les etapes, per la regla de Naismith', 'sumando las etapas, por la regla de Naismith'),
          },
        ]}
        note={lang === 'es' ? (
          <>
            Distancias calculadas a partir del trazado y cotas de un modelo de elevación; el
            detalle de cada etapa está en su ficha.
            {axis.comarques.length > 0 && (
              axis.comarques.length === 1
                ? <> Todo el eje está dentro {deComarca(comarques.get(axis.comarques[0]) ?? axis.comarques[0], lang)}.</>
                : <> Pasa por {axis.comarques.length} comarcas.</>
            )}
          </>
        ) : (
          <>
            Distàncies calculades del traçat i cotes d&apos;un model d&apos;elevació; el
            detall de cada etapa és a la seva fitxa.
            {axis.comarques.length > 0 && (
              axis.comarques.length === 1
                ? <> Tot l&apos;eix és dins {deComarca(comarques.get(axis.comarques[0]) ?? axis.comarques[0])}.</>
                : <> Passa per {axis.comarques.length} comarques.</>
            )}
          </>
        )}
        aside={(
          /*
            On cau cada etapa. El número és la posició, que és el que lliga el
            mapa amb la llista de sota: sense ell serien vint punts iguals.
          */
          <section className="card" aria-labelledby="h-mapa">
            <h2 id="h-mapa" className="card-label">{t('On comença cada etapa', 'Dónde empieza cada etapa')}</h2>
            <PointsMap
              scale={1.4}
              outline={geo.features}
              projection={geo.projection}
              width={geo.width}
              height={geo.height}
              labels={false}
              values
              maxHeight={440}
              ariaLabel={t(
                `Mapa amb l'inici de les ${axis.legs.length} etapes del ${axis.ref}`,
                `Mapa con el inicio de las ${axis.legs.length} etapas del ${axis.ref}`,
              )}
              points={axis.legs.map((r) => ({
                key: r.slug,
                lat: r.start.lat,
                lon: r.start.lon,
                fill: 'var(--accent)',
                ink: 'var(--paper)',
                value: String(r.leg),
                r: 13,
                tip: `${r.leg}. ${r.name} · ${num(r.km, 1)} km`,
              }))}
              footer={lang === 'es' ? (
                <>
                  El número es la posición de la etapa dentro del eje, y el punto es
                  donde empieza. El trazado de cada una está en su ficha.
                </>
              ) : (
                <>
                  El número és la posició de l&apos;etapa dins de l&apos;eix, i el punt és
                  on comença. El traçat de cada una és a la seva fitxa.
                </>
              )}
            />
          </section>
        )}
      />

      <Section id="etapes" title={t(`Les ${axis.legs.length} etapes, en ordre`, `Las ${axis.legs.length} etapas, en orden`)}>
        <div className="card">
          <form action={`/senderisme/rutes/eix/${axis.slug}#etapes`} method="get" className="mb-4 flex flex-wrap items-end gap-3">
            <label className="text-[14px] text-[var(--ink-2)]">
              <span className="mb-1 block">{t('El temps de', 'El tiempo de')}</span>
              <select name="dia" defaultValue={day} className="rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-[15px] text-[var(--ink)]">
                {days.map((d) => <option key={d} value={d}>{capFirst(relativeDay(d, today, lang))}</option>)}
              </select>
            </label>
            <button type="submit" className="rounded-xl bg-[var(--accent)] px-4 py-2 text-[15px] font-semibold text-[#0b1220]">{t('Mostra', 'Mostrar')}</button>
          </form>
          {/*
            En dues columnes que es llegeixen de dalt a baix, i no fila a fila:
            l'ordre és el de caminar-les. Per això són columnes de CSS i no la
            graella de `.rows-cols`, que ompliria 1-2 / 3-4. D'aquella classe
            se'n fa servir la ratlla a sota de cada fila —amb la de dalt, la
            segona columna començava amb una ratlla penjada— i el `display` en
            línia li treu la graella.
          */}
          <ol
            className="rows rows-cols lg:columns-2 lg:gap-x-10 [&>li]:break-inside-avoid"
            style={{ display: 'block' }}
          >
            {axis.legs.map((r, i) => {
              /*
                El salt es diu on passa, i només quan passa.

                A quatre eixos la sèrie d'OSM es parteix —hi falta un enllaç, o
                el recorregut és circular— i llavors passar d'una etapa a la
                següent no és una cosa que es pugui caminar. Posant-les seguides
                sense dir res, la llista prometria una continuïtat que no hi és.
              */
              const wx = weather.get(r.slug);
              const breaks = i < axis.legs.length - 1 && !r.linked;
              return (
                <li key={r.slug} className={breaks ? 'flex-wrap' : undefined}>
                  <span
                    aria-hidden
                    className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-xs font-semibold tabular-nums text-[var(--paper)]"
                  >
                    {r.leg}
                  </span>
                  <Link href={`/senderisme/rutes/${r.slug}`} className="row-main flex-1">
                    <span className="block text-[15px] font-[550] leading-snug">
                      <span className="sr-only">{r.leg}. </span>
                      {r.from && r.to ? `${r.from} → ${r.to}` : r.name}
                    </span>
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-[var(--muted)]">
                      {[
                        r.from && r.to ? r.name : null,
                        r.minM != null && r.maxM != null ? `${int(r.minM)}–${int(r.maxM)} m` : null,
                        r.comarques.length
                          ? r.comarques.map((c) => comarcaName(comarques.get(c) ?? c, lang)).join(' · ')
                          : null,
                      ].filter(Boolean).join(' · ')}
                    </span>
                    {wx && (
                      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--ink-2)]">
                        <WeatherIcon code={wx.code} lang={lang} size={26} />
                        <span className="whitespace-nowrap">{pill(wx.min)} {pill(wx.max)}</span>
                        <span className="tnum">
                          {[
                            wx.mm > 0 ? `${num(wx.mm, 1)} mm` : wx.prob >= 20 ? t(`${int(wx.prob)} % de pluja`, `${int(wx.prob)} % de lluvia`) : t('sense pluja', 'sin lluvia'),
                            wx.snowFrom != null && t(`neu des de ${int(wx.snowFrom)} m`, `nieve desde ${int(wx.snowFrom)} m`),
                            wx.gust != null && `${int(msToKmh(wx.gust))} km/h`,
                          ].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    )}
                  </Link>
                  <span className="row-value">{num(r.km, 1)} km</span>
                  {breaks && (
                    <p className="w-full pl-10 text-xs text-[var(--muted)]">
                      {lang === 'es' ? (
                        <>
                          Aquí la serie de OpenStreetMap se rompe: la etapa siguiente no
                          empieza donde acaba esta.
                        </>
                      ) : (
                        <>
                          Aquí la sèrie d&apos;OpenStreetMap es trenca: l&apos;etapa següent no
                          comença on acaba aquesta.
                        </>
                      )}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="source measure">
            {t(
              'La temperatura és la més baixa i la més alta entre les 8 i les 20 h, comptant el punt més alt i el més baix de cada etapa. La ratxa és la de la zona: a les carenes pot ser molt més forta. ',
              'La temperatura es la más baja y la más alta entre las 8 y las 20 h, contando el punto más alto y el más bajo de cada etapa. La racha es la de la zona: en las crestas puede ser mucho más fuerte. ',
            )}
            {lang === 'es' ? (
              <>
                En OpenStreetMap una ruta larga es una relación por etapa, todas con el
                mismo código. El orden de esta lista sale de encadenar el final
                de cada etapa con el principio de la siguiente, no de cómo estén numeradas.
                {axis.breaks > 0 && (
                  <> En este {axis.breaks === 1 ? 'se rompe una' : `se rompen ${axis.breaks}`}, y
                  queda indicado en la lista.</>
                )}
              </>
            ) : (
              <>
                A OpenStreetMap un itinerari llarg és una relació per etapa, totes amb el
                mateix codi. L&apos;ordre d&apos;aquesta llista surt d&apos;encadenar el final
                de cada etapa amb el principi de la següent, no de com estiguin numerades.
                {axis.breaks > 0 && (
                  <> En aquest {axis.breaks === 1 ? "se'n trenca una" : `se'n trenquen ${axis.breaks}`}, i
                  queda dit a la llista.</>
                )}
              </>
            )}
          </p>
        </div>
      </Section>

      {variants.length > 0 && (
        <Section
          id="variants"
          title={lang === 'es'
            ? (variants.length === 1 ? 'Una variante señalizada' : `${variants.length} variantes señalizadas`)
            : (variants.length === 1 ? 'Una variant senyalitzada' : `${variants.length} variants senyalitzades`)}
        >
          <div className="card">
            <ul className="rows">
              {variants.map((v) => (
                <li key={v.slug}>
                  <Link href={`/senderisme/rutes/${v.slug}`} className="row-main">
                    <span className="row-title">{v.name}</span>
                    <span className="row-sub tnum">{v.ref}</span>
                  </Link>
                  <span className="row-value">{num(v.km, 1)} km</span>
                </li>
              ))}
            </ul>
            <p className="source measure">
              {lang === 'es' ? (
                <>
                  Recorridos alternativos con código propio: el número que va después del punto es el
                  que indica que son variantes del {axis.ref}.
                </>
              ) : (
                <>
                  Recorreguts alternatius amb codi propi: el número de després del punt és el
                  que diu que són variants del {axis.ref}.
                </>
              )}
            </p>
          </div>
        </Section>
      )}
    </article>
  );
}
