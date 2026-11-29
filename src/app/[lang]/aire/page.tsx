import type { Metadata } from 'next';
import Link from '@/components/Link';
import { articleFirst, dateLong, num, placeName } from '@/lib/format';
import { zoneLabel } from '@/lib/zones';
import { sourceText } from '@/lib/sea';
import { getLang } from '@/lib/i18n';
import { tr, type Lang } from '@/lib/lang';
import { fold, match } from '@/lib/search-match';
import { airStations, stationKind, type AirStation } from '@/lib/air-stations';
import { PointsMap } from '@/components/PointsMap';
import { mapOutline } from '@/lib/map';
import { projectToMap } from '@/lib/mercator';
import { JsonLd, breadcrumbLd, graph } from '@/components/JsonLd';
import { PageHero } from '@/components/PageHero';
import { Fold } from '@/components/Fold';
import { alternatesFor } from '@/lib/site';

/**
 * La calidad del aire medida, estación por estación.
 *
 * Es la contrapartida honesta del bloque de CAMS que ya sale en cada ficha: allí
 * un modelo de 11 km dice cómo está el aire **ahora** en todas partes; aquí unos
 * aparatos dicen cómo estuvo **ayer** donde los hay.
 *
 * La página existe en buena medida para poder decir esa diferencia en voz alta.
 * Y para decir la otra que casi nadie explica: **el tipo de estación cambia lo
 * que mide más que la distancia**. Una de tráfico en una calle con cuesta y otra
 * de fondo en un parque, a un kilómetro, dan NO₂ que no se parecen — y las dos
 * están bien.
 *
 * ## «Ayer» no se escribe
 *
 * El día de la serie se escribe con su fecha y no como «ahir»: cuando la XVPCA
 * deja de publicar —pasó el 10 de septiembre de 2026— el último día completo
 * puede ser de hace una semana, y la cabecera diría que es de ayer.
 */
/*
 * Es genera a cada petició i el CDN la guarda cinc minuts, sense servir mai la
 * còpia vella: la regla i el perquè són a `next.config.ts`, «Les pàgines amb
 * dades d'ara».
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLang();
  return {
    title: tr(lang, 'Qualitat de l’aire mesurada a Catalunya', 'Calidad del aire medida en Cataluña'),
    description: tr(lang,
      'Les mitjanes diàries de NO₂, ozó i partícules a les estacions de la Xarxa de '
      + 'Vigilància i Previsió de la Contaminació Atmosfèrica.',
      'Las medias diarias de NO₂, ozono y partículas en las estaciones de la Xarxa de '
      + 'Vigilància i Previsió de la Contaminació Atmosfèrica.'),
    alternates: alternatesFor('/aire'),
  };
}

/** Los que se muestran en columna, en el orden en que importan. */
const COLUMNS = [
  { slug: 'no2', label: 'NO₂' },
  { slug: 'o3', label: 'O₃' },
  { slug: 'pm10', label: 'PM10' },
  { slug: 'pm2_5', label: 'PM2,5' },
  { slug: 'so2', label: 'SO₂' },
];

function value(s: AirStation, slug: string): number | null {
  return s.measurements.find((m) => m.slug === slug && m.dailyMean != null)?.dailyMean ?? null;
}

/**
 * Els valors guia de l'OMS per a la mitjana de 24 hores (2021), en µg/m³.
 *
 * Són els únics que es poden posar al costat d'una mitjana diària. L'ozó no hi
 * és: el seu és de vuit hores, i comparar-l'hi seria comparar dues coses.
 */
const OMS: Record<string, number> = { no2: 25, pm10: 45, pm2_5: 15, so2: 40 };

/** Verd per sota del valor guia, taronja per sobre i vermell al doble. */
function omsColor(v: number, guide: number): string {
  if (v <= guide) return v <= guide / 2 ? 'oklch(76% 0.15 155)' : 'oklch(86% 0.15 115)';
  return v <= guide * 2 ? 'oklch(76% 0.16 65)' : 'oklch(62% 0.21 25)';
}

/** L'estació amb el valor més alt —o el més baix— d'un contaminant, i el valor. */
function extreme(list: AirStation[], slug: string, dir: 'max' | 'min') {
  return list
    .map((s) => ({ s, v: value(s, slug) }))
    .filter((x): x is { s: AirStation; v: number } => x.v != null)
    .sort((a, b) => (dir === 'max' ? b.v - a.v : a.v - b.v))[0] ?? null;
}

/** Les zones, per agrupar les estacions per on són. Una comarca que no hi sigui va a «Altres». */
const ZONES: Array<[string, string[]]> = [
  ['Barcelona i rodalia', ['Barcelonès', 'Baix Llobregat', 'Vallès Occidental', 'Vallès Oriental', 'Maresme']],
  ['Catalunya central i Penedès', ['Bages', 'Osona', 'Anoia', 'Berguedà', 'Alt Penedès', 'Garraf']],
  ['Comarques de Girona', ['Gironès', 'Alt Empordà', 'Baix Empordà', 'Garrotxa', 'Ripollès', 'Selva']],
  ['Camp de Tarragona', ['Tarragonès', 'Baix Camp', 'Alt Camp', 'Priorat']],
  ['Terres de l’Ebre', ['Baix Ebre', 'Montsià', 'Terra Alta', "Ribera d'Ebre"]],
  ['Ponent i Pirineu', ['Segrià', 'Garrigues', 'Noguera', 'Cerdanya', 'Pallars Jussà', 'Pallars Sobirà']],
];

const slug = (s: string) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

type Params = Promise<{ q?: string }>;

export default async function AirePage({ searchParams }: { searchParams: Params }) {
  const [data, params, lang] = await Promise.all([airStations(), searchParams, getLang()]);
  const t = (ca: string, es: string) => tr(lang, ca, es);

  const trail = [
    { nom: t('Catalunya', 'Cataluña'), path: '/' },
    { nom: t('Aire mesurat', 'Aire medido'), path: '/aire' },
  ];

  if (!data?.list.length) {
    return (
      <article>
        <JsonLd data={graph(breadcrumbLd(trail, lang))} />
        <PageHero
          crumbs={trail}
          eyebrow={t("Qualitat de l'aire", 'Calidad del aire')}
          icon="haze"
          title={t("L'aire, mesurat", 'El aire, medido')}
          lead={t(
            'Ara mateix no hi ha mesures de la XVPCA. Torneu-hi en una estona.',
            'Ahora mismo no hay medidas de la XVPCA. Vuelva dentro de un rato.',
          )}
        />
      </article>
    );
  }

  const rows = [...data.list].sort((a, b) => (value(b, 'no2') ?? -1) - (value(a, 'no2') ?? -1));

  const zoneOf = (st: AirStation) => ZONES.find(([, cs]) => cs.includes(st.comarca))?.[0] ?? 'Altres';
  const zones: Array<[string, AirStation[]]> = [...ZONES.map(([z]) => z), 'Altres']
    .map((z) => [z, rows.filter((st) => zoneOf(st) === z)] as [string, AirStation[]])
    .filter(([, list]) => list.length > 0);

  // El cercador: pel nom de l'estació o pel poble on és.
  const q = (params.q ?? '').trim().slice(0, 60);
  const fq = fold(q);
  const hits = fq
    ? rows
      .map((st) => ({ st, score: Math.max(match(fq, st.name), match(fq, articleFirst(st.municipality))) }))
      .filter((h) => h.score > 0)
      .sort((x, y) => y.score - x.score)
      .map((h) => h.st)
    : [];
  const suggestions = [...new Set(rows.flatMap((st) => [st.name, placeName(articleFirst(st.municipality), lang)]))]
    .sort((x, y) => x.localeCompare(y, lang));

  const outline = mapOutline();
  const [bx0, by0] = projectToMap(1.86, 41.68, outline.projection);
  const [bx1, by1] = projectToMap(2.46, 41.24, outline.projection);
  const BCN_VIEW: [number, number, number, number] = [bx0, by0, bx1 - bx0, by1 - by0];
  const mapped = data.list
    .map((st) => ({ s: st, v: value(st, 'no2') }))
    .filter((x): x is { s: typeof x.s; v: number } => x.v != null);

  const pointsOf = (r: number) => mapped.map((m) => ({
    key: m.s.code, lat: m.s.lat, lon: m.s.lon, r,
    fill: omsColor(m.v, OMS.no2),
    tip: `${m.s.name}: ${num(m.v, 1)} µg/m³ de NO₂`,
  }));
  const over = (slug: string) => data.list.filter((x) => (value(x, slug) ?? 0) > OMS[slug]).length;
  const overNo2 = over('no2');
  const overPm = data.list.filter((x) => (value(x, 'pm2_5') ?? 0) > OMS.pm2_5 || (value(x, 'pm10') ?? 0) > OMS.pm10).length;

  const no2Max = extreme(data.list, 'no2', 'max');
  const pm10Max = extreme(data.list, 'pm10', 'max');

  const stat = (label: string, x: { s: AirStation; v: number } | null, sub?: string) => x && {
    label,
    value: num(x.v, 1),
    unit: 'µg/m³',
    sub: sub ? `${x.s.name} · ${sub}` : x.s.name,
  };

  return (
    <article>
      <JsonLd data={graph(breadcrumbLd(trail, lang))} />

      <PageHero
        crumbs={trail}
        eyebrow={t("Qualitat de l'aire", 'Calidad del aire')}
        icon="haze"
        title={t("L'aire, mesurat", 'El aire, medido')}
        lead={lang === 'es' ? (
          <>
            Medias de todo el día en {rows.length} estaciones de la XVPCA,{' '}
            {data.day ? <>del <strong>{dateLong(data.day, lang)}</strong></> : 'del último día completo'}.{' '}
            No es el aire de ahora: el registro lleva unas veinte horas de retraso.
          </>
        ) : (
          <>
            Mitjanes de tot el dia a {rows.length} estacions de la XVPCA,{' '}
            {data.day ? <>de <strong>{dateLong(data.day)}</strong></> : 'del darrer dia complet'}.{' '}
            No és l&apos;aire d&apos;ara: el registre porta unes vint hores de retard.
          </>
        )}
        stats={[
          stat(t('NO₂ més alt', 'NO₂ más alto'), no2Max),
          {
            label: t('NO₂ per sobre de la guia', 'NO₂ por encima de la guía'),
            value: String(overNo2),
            unit: `de ${mapped.length}`,
            sub: t("estacions, la de l'OMS per a un dia", 'estaciones, la de la OMS para un día'),
          },
          {
            label: t('Partícules per sobre', 'Partículas por encima'),
            value: String(overPm),
            unit: overPm === 1 ? t('estació', 'estación') : t('estacions', 'estaciones'),
            sub: pm10Max ? `${t('PM10 més alt', 'PM10 más alto')}: ${num(pm10Max.v, 1)} µg/m³, ${pm10Max.s.name}` : null,
          },
        ]}
        note={lang === 'es' ? (
          <>
            El registro se actualiza una vez al día de madrugada. El índice de cada
            ficha es de un modelo, cubre todo el territorio y sí va al día: son dos
            cosas útiles y distintas.
          </>
        ) : (
          <>
            El registre s&apos;actualitza un cop al dia de matinada. L&apos;índex de cada
            fitxa és d&apos;un model, cobreix tot el territori i sí que va al dia: són dues
            coses útils i diferents.
          </>
        )}
        aside={mapped.length > 0 && (
          /*
            On són les estacions i quant hi van mesurar.

            La pàgina era una taula de 76 files ordenada per NO₂, i una taula no
            diu que el diòxid de nitrogen és una cosa de trànsit i que per tant es
            concentra a l'àrea de Barcelona. El mapa ho diu sense una frase.

            El color és **relatiu al pitjor del dia** i no una banda oficial: les
            bandes europees són d'un índex horari i això és una mitjana diària. El
            peu ho diu, perquè un mapa amb els colors de l'índex i uns valors que
            no són els que l'índex classifica seria una etiqueta manllevada.
          */
          <section className="card" aria-label={t('El diòxid de nitrogen mesurat, al mapa', 'El dióxido de nitrógeno medido, en el mapa')}>
            <p className="card-label">
              {/* eslint-disable-next-line @next/next/no-img-element -- icona SVG de 2 kB */}
              <img src="/icons/w/haze.svg" width={22} height={22} alt="" />
              {t('Diòxid de nitrogen', 'Dióxido de nitrógeno')}
            </p>
            <PointsMap
              scale={2}
              outline={outline.features}
              projection={outline.projection}
              width={outline.width}
              height={outline.height}
              maxHeight={300}
              ariaLabel={t(
                `Mapa de Catalunya amb el diòxid de nitrogen mesurat a ${mapped.length} estacions`,
                `Mapa de Cataluña con el dióxido de nitrógeno medido en ${mapped.length} estaciones`,
              )}
              points={pointsOf(6)}
            />
            <p className="card-label mt-4">{t('Barcelona i rodalia', 'Barcelona y alrededores')}</p>
            <PointsMap
              scale={0.62}
              outline={outline.features}
              projection={outline.projection}
              width={outline.width}
              height={outline.height}
              view={BCN_VIEW}
              ariaLabel={t('Detall de Barcelona i rodalia', 'Detalle de Barcelona y alrededores')}
              points={pointsOf(13)}
            />
            <p className="aire-legend" aria-hidden="true">
              <span><i style={{ background: omsColor(5, 25) }} />{t('fins a la meitat', 'hasta la mitad')}</span>
              <span><i style={{ background: omsColor(20, 25) }} />{t('per sota de la guia', 'por debajo de la guía')}</span>
              <span><i style={{ background: omsColor(30, 25) }} />{t('per sobre', 'por encima')}</span>
              <span><i style={{ background: omsColor(60, 25) }} />{t('el doble', 'el doble')}</span>
            </p>
            <p className="source">
              {t("El color compara la mitjana del dia amb el valor guia de l'OMS per a 24 hores: 25 µg/m³ de NO₂. Ve sobretot del trànsit, i s'acumula on n'hi ha.",
                'El color compara la media del día con el valor guía de la OMS para 24 horas: 25 µg/m³ de NO₂. Viene sobre todo del tráfico, y se acumula donde lo hay.')}
            </p>
          </section>
        )}
      />

      {/*
        El cercador de la pàgina: el poble o l'estació. Sense script, com el de
        /mar: el formulari torna aquí amb `?q=` i el servidor filtra.
      */}
      <form action="/aire#cerca" method="get" role="search" id="cerca" className="mar-search mt-6">
        <label htmlFor="aire-q" className="sr-only">{t('Cerca un poble o una estació', 'Busque un pueblo o una estación')}</label>
        <input
          id="aire-q"
          name="q"
          type="search"
          defaultValue={q}
          list="aire-llocs"
          placeholder={t('Cerca un poble o una estació', 'Busque un pueblo o una estación')}
          autoComplete="off"
        />
        <button type="submit">{t('Cerca', 'Buscar')}</button>
        <datalist id="aire-llocs">
          {suggestions.map((n) => <option key={n} value={n} />)}
        </datalist>
      </form>

      {q && (
        <section className="mb-6" aria-label={t(`Resultats per ${q}`, `Resultados para ${q}`)}>
          <p className="card-label">
            {hits.length > 0
              ? t(
                `${hits.length === 1 ? 'Una estació' : `${hits.length} estacions`} per «${q}»`,
                `${hits.length === 1 ? 'Una estación' : `${hits.length} estaciones`} para «${q}»`,
              )
              : t(
                `Cap estació no es diu «${q}» ni és en un poble que es digui així`,
                `Ninguna estación se llama «${q}» ni está en un pueblo que se llame así`,
              )}
          </p>
          {hits.length > 0 && (
            <ul className="air-grid">
              {hits.map((s) => <StationCard key={s.code} s={s} lang={lang} />)}
            </ul>
          )}
          <p className="card-foot"><Link href="/aire">{t('Totes les estacions ›', 'Todas las estaciones ›')}</Link></p>
        </section>
      )}

      {/* Les zones, per saltar-hi. Són àncores: no cal cap script. */}
      <nav aria-label={t('Zones', 'Zonas')} className="mb-2">
        <ul className="chips">
          {zones.map(([name]) => (
            <li key={name}><a href={`#zona-${slug(name)}`}>{zoneLabel(name, lang)}</a></li>
          ))}
        </ul>
      </nav>

      {/*
        Les estacions, zona per zona i de la que en té més a la que menys.

        Fins al 9 d'octubre de 2026 era una taula de 73 files i set columnes
        ordenada per NO₂ que al mòbil calia arrossegar de costat. Ara, com a
        /mar: una targeta per estació, agrupades per on són.
      */}
      {zones.map(([name, list]) => {
        const no2 = list.map((s) => value(s, 'no2')).filter((v): v is number => v != null);
        return (
          <section key={name} id={`zona-${slug(name)}`} className="section scroll-mt-4" aria-labelledby={`h-${slug(name)}`}>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 id={`h-${slug(name)}`} className="card-title">{zoneLabel(name, lang)}</h2>
              <p className="text-[13px] text-[var(--muted)] tnum">
                {list.length} {list.length === 1 ? t('estació', 'estación') : t('estacions', 'estaciones')}
                {no2.length > 0 && <> · NO₂ de {num(Math.min(...no2), 0)} a {num(Math.max(...no2), 0)} µg/m³</>}
              </p>
            </div>
            <ul className="air-grid">
              {list.map((s) => <StationCard key={s.code} s={s} lang={lang} />)}
            </ul>
          </section>
        );
      })}

      <p className="source mt-6">
        {lang === 'es' ? (
          <>
            {sourceText(data.source, lang)}. Medias de las 24 horas, en µg/m³, y solo con el día entero: una
            media de media jornada no es una media diaria. La raya de cada barra es el valor guía
            de la OMS para 24 horas: NO₂ 25, PM10 45, PM2,5 15 y SO₂ 40. El del ozono es de ocho horas y no se puede comparar.
          </>
        ) : (
          <>
            {data.source}. Mitjanes de les 24 hores, en µg/m³, i només amb el dia sencer: una
            mitjana de mitja jornada no és una mitjana diària. La ratlla de cada barra és el valor guia
            de l&apos;OMS per a 24 hores: NO₂ 25, PM10 45, PM2,5 15 i SO₂ 40. El de l&apos;ozó és de vuit hores i no s&apos;hi pot comparar.
          </>
        )}
      </p>

      <div className="mt-10">
        <Fold title={t('Com es llegeix', 'Cómo se lee')} summary={t("El tipus d'estació i l'ozó", 'El tipo de estación y el ozono')}>
          {lang === 'es' ? (
            <div className="card prose">
              <p>
                <strong>El tipo de estación cambia lo que mide más que la
                distancia.</strong> Una de tráfico junto a una vía con pendiente y una de
                fondo en un parque, a un kilómetro la una de la otra, dan NO₂ que no se
                parecen, y las dos están bien. Debajo del nombre de cada una dice de qué
                tipo es.
              </p>
              <p>
                <strong>El ozono hace el camino contrario que el tráfico:</strong> sube donde hay
                menos coches y más sol, porque los óxidos de nitrógeno lo destruyen. Un ozono alto
                en una estación rural y bajo en la ciudad es el comportamiento normal.
              </p>
            </div>
          ) : (
          <div className="card prose">
            <p>
              <strong>El tipus d&apos;estació canvia el que mesura més que la
              distància.</strong> Una de trànsit al costat d&apos;una via amb pendent i una de
              fons en un parc, a un quilòmetre l&apos;una de l&apos;altra, donen NO₂ que no
              s&apos;assemblen, i les dues estan bé. A sota del nom diu de quina mena
              és cadascuna.
            </p>
            <p>
              <strong>L&apos;ozó fa el camí contrari que el trànsit:</strong> puja on hi ha
              menys cotxes i més sol, perquè els òxids de nitrogen el destrueixen. Un ozó alt
              en una estació rural i baix a la ciutat és el comportament normal.
            </p>
          </div>
          )}
        </Fold>
      </div>
    </article>
  );
}

/**
 * Una estació: on és, de quina mena, i cada contaminant en una barra.
 *
 * La barra acaba al doble del valor guia i la ratlla n'és la meitat, o sigui la
 * guia: «32 µg/m³» sol no diu si és molt o poc.
 */
function StationCard({ s, lang }: { s: AirStation; lang: Lang }) {
  const town = placeName(articleFirst(s.municipality), lang);
  const o3 = value(s, 'o3');
  return (
    <li className="card air-st">
      <h3 className="tram-name">
        {s.name}
        <span className="block text-[12.5px] font-normal text-[var(--muted)]">
          {fold(s.name).startsWith(fold(town)) ? '' : `${town} · `}{stationKind(s, lang)}
        </span>
      </h3>
      <dl>
        {(['no2', 'pm10', 'pm2_5', 'so2'] as const).map((slug) => {
          const v = value(s, slug);
          if (v == null) return null;
          const guide = OMS[slug];
          return (
            <div key={slug}>
              <dt>{COLUMNS.find((x) => x.slug === slug)!.label}</dt>
              <dd>
                <span className="bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(2, (v / guide) * 50))}%`, background: omsColor(v, guide) }} /></span>
                <b className="tnum">{num(v, 1)}</b>
              </dd>
            </div>
          );
        })}
        {o3 != null && (
          <div>
            <dt>O₃</dt>
            <dd><span /><b className="tnum">{num(o3, 1)}</b></dd>
          </div>
        )}
      </dl>
    </li>
  );
}
