import type { Metadata } from 'next';
import Link from '@/components/Link';
import { operaRadar, radar, windField } from '@/lib/weather';
import { allComarques, comarcaPathsOn, locationByPath, municipisOfComarca } from '@/lib/territory';
import { project } from '@/lib/mercator';
import { municipalTemperatures, warningOverlay } from '@/lib/map';
import { ago, dateLong, hour, hourSpoken, num, placeName } from '@/lib/format';
import RadarMap, { type RadarMapFrame } from '@/components/RadarMap';
import { TemperatureLegend } from '@/components/TemperatureMap';
import { JsonLd, breadcrumbLd, graph } from '@/components/JsonLd';
import { PageHero } from '@/components/PageHero';
import { Fold } from '@/components/Fold';
import { NOWCAST_PUBLIC, VIEW, latOf, lonOf } from '@/lib/radar-grid';
import { rainColor } from '@/lib/radar-now';
import { MAP_BOX } from '@/lib/webmap';
import { getLang } from '@/lib/i18n';
import { tr, type Lang } from '@/lib/lang';
import { alternatesFor } from '@/lib/site';

/**
 * El radar: on plou ara, en un mapa que es mou.
 *
 * ## Una pàgina i no dues
 *
 * Fins al 6 d'octubre de 2026 hi havia `/radar`, una imatge fixa amb el
 * reproductor fet de CSS i sis zones per acostar-s'hi, i `/mapa/interactiu`,
 * el mapa de MapLibre amb la pluja, la temperatura, el vent i els avisos. La
 * segona era la que deixava veure **on cau exactament** la pluja, i era la que
 * costava més de trobar. Ara n'hi ha una: el mapa que es mou, amb els controls
 * del radar. `/mapa/interactiu` redirigeix aquí (`next.config.ts`).
 *
 * ## Sense JavaScript
 *
 * Es veu l'última imatge del radar dibuixada pel servidor: les mateixes
 * tessel·les, les fronteres de l'ICGC i les ciutats de referència. És el que
 * llegeix un cercador i el que veu qui no executa res; amb JavaScript, el mapa
 * la tapa, i les imatges ja baixades són les mateixes adreces que demana.
 *
 * ## Les adreces
 *
 * `?lloc=/conca-de-barbera/…` obre centrat en un lloc amb una agulla —és on
 * porta l'enllaç de cada fitxa— i
 * `?avisos=1` obre amb els avisos encesos, que és com s'hi arriba des de
 * `/avisos`. Sense res, Catalunya sencera i els avisos apagats: pintats
 * d'entrada tapaven la pluja que es ve a mirar.
 *
 * ## Lo que un radar no es
 *
 * Mide gotas en el aire, no lluvia en el suelo. En verano, con la capa baja
 * seca, media Catalunya ve ecos que se evaporan antes de llegar abajo; en el
 * Pirineo el relieve tapa el haz y hay valles enteros que el radar no ve. Un
 * mapa que no lo advierte hace que la gente crea que el radar se ha
 * equivocado, cuando lo que ha fallado es la explicación.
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
    title: tr(lang, 'Radar de pluja a Catalunya', 'Radar de lluvia en Cataluña'),
    description: tr(lang,
      'On plou ara mateix a Catalunya: el radar de les dues últimes hores i la previsió de les dues següents, en un mapa '
      + 'que es pot moure i ampliar, amb la temperatura de cada municipi, el vent '
      + 'previst i els avisos oficials. Cartografia de l’ICGC.',
      'Dónde llueve ahora mismo en Cataluña: el radar de las dos últimas horas y la previsión de las dos siguientes, en un mapa '
      + 'que se puede mover y ampliar, con la temperatura de cada municipio, el viento '
      + 'previsto y los avisos oficiales. Cartografía del ICGC.'),
    alternates: alternatesFor('/radar'),
  };
}

type Params = Promise<{ lloc?: string; avisos?: string; futur?: string }>;


/**
 * Quant pot distar l'hora del vent de l'última imatge del radar.
 *
 * El vent es publica per hores en punt i el radar cada deu minuts, així que
 * l'hora més propera és, com a molt, a mitja hora — i a una hora i poc quan la
 * predicció ja ha descartat l'hora en curs. Més enllà, el radar o el vent estan
 * endarrerits, i ensenyar-los junts seria posar el vent d'una tarda damunt de
 * la pluja d'una altra.
 */
const WIND_MAX_GAP_S = 90 * 60;

/**
 * Ciutats de referència per a la imatge sense JavaScript.
 *
 * Sense noms, el mapa és una taca de colors damunt d'una silueta. Es trien per
 * població i es descarten les que cauen a menys de 32 km d'una ja triada: així
 * no surten cinc etiquetes apilades a l'àrea metropolitana i cap a Ponent. El
 * mapa que es mou no les necessita: la cartografia de l'ICGC ja porta els noms.
 */
function referenceCities(limit = 9): Array<{ nom: string; lat: number; lon: number; path: string }> {
  const all = allComarques()
    .flatMap((c) => municipisOfComarca(c.codi))
    .filter((m) => m.lat != null && m.lon != null && (m.poblacio ?? 0) > 0)
    .sort((a, b) => (b.poblacio ?? 0) - (a.poblacio ?? 0));

  const out: Array<{ nom: string; lat: number; lon: number; path: string }> = [];
  for (const m of all) {
    if (out.length >= limit) break;
    const far = out.every((o) => {
      const dLat = (o.lat - m.lat!) * 111;
      const dLon = (o.lon - m.lon!) * 111 * Math.cos((m.lat! * Math.PI) / 180);
      return Math.hypot(dLat, dLon) > 32;
    });
    if (far) out.push({ nom: m.nom, lat: m.lat!, lon: m.lon!, path: m.path });
  }
  return out;
}

/** L'escala de colors del radar, amb el que vol dir cada color. */
function RainLegend({ lang }: { lang: Lang }) {
  const steps = [15, 20, 25, 30, 35, 40, 45, 50, 55];
  const words = lang === 'es' ? ['débil', 'moderada', 'fuerte', 'muy fuerte'] : ['feble', 'moderada', 'forta', 'molt forta'];
  return (
    <div className="max-w-sm">
      <div className="flex h-2.5 overflow-hidden rounded-full" aria-hidden>
        {steps.map((d) => {
          const [r, g, b] = rainColor(d + 2);
          return <span key={d} className="flex-1" style={{ background: `rgb(${r} ${g} ${b})` }} />;
        })}
      </div>
      <p className="mt-1 flex justify-between text-[11px]">
        {words.map((w) => <span key={w}>{w}</span>)}
      </p>
    </div>
  );
}

export default async function RadarPage({ searchParams }: { searchParams: Params }) {
  const lang = await getLang();
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const [data, opera, air, temps, warnings, params] = await Promise.all([
    radar(),
    operaRadar(),
    windField(),
    municipalTemperatures(),
    warningOverlay(lang),
    searchParams,
  ]);

  const trail = [
    { nom: t('Catalunya', 'Cataluña'), path: '/' },
    { nom: 'Radar', path: '/radar' },
  ];

  if (!data) {
    return (
      <article data-wide>
        <JsonLd data={graph(breadcrumbLd(trail, lang))} />
        <PageHero
          crumbs={trail}
          eyebrow={t('Radar de pluja', 'Radar de lluvia')}
          icon="rain"
          title={t('On plou ara mateix', 'Dónde llueve ahora mismo')}
          lead={t('Encara no hi ha cap imatge de radar.', 'Todavía no hay ninguna imagen de radar.')}
        />
      </article>
    );
  }

  const { grid, tiles } = data;
  const nowcast = opera && (NOWCAST_PUBLIC || params.futur === '1') ? opera : null;

  /*
   * El futur és el mateix radar avançat (OPERA, `nowcast.ts`), no un model.
   *
   * Fins al 29 de setembre de 2026 la línia de temps seguia endavant amb la
   * predicció pintada com un camp. Es va treure: un model no es mou com un eco
   * de radar, i a la pantalla semblava que la pluja saltava d'un lloc a un
   * altre en passar del present al futur. Sense OPERA recent, la barra torna a
   * ser només passat i present.
   */
  const frames: RadarMapFrame[] = data.frames.map((f) => ({
    time: f.time, label: hour(f.local), kind: f.kind,
  }));
  const lastPast = data.frames.map((f) => f.kind).lastIndexOf('past');
  const frame = nowcast
    ? {
      time: nowcast.time,
      local: new Date(nowcast.time * 1000).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', 'T'),
    }
    : data.frames[Math.max(lastPast, 0)];

  // ── On obre ───────────────────────────────────────────────────────────────
  const place = params.lloc ? locationByPath(params.lloc) : undefined;
  const focus = place?.lat != null && place.lon != null
    ? { point: { lon: place.lon, lat: place.lat, name: placeName(place.nom, lang) } }
    : null;

  // ── El vent d'ara, i una sola hora ────────────────────────────────────────
  /*
   * L'hora de la predicció més propera a l'última imatge del radar, que és el
   * «ara» de la pàgina, i només si hi és prou a prop. El rellotge no entra
   * aquí: l'instant de referència és el del radar, que ja és una dada.
   */
  const nearest = air
    ? air.hours.reduce((best, h) => (
      Math.abs(h.time - frame.time) < Math.abs(best.time - frame.time) ? h : best
    ))
    : null;
  const windHour = nearest && Math.abs(nearest.time - frame.time) <= WIND_MAX_GAP_S ? nearest : null;

  // ── La imatge sense JavaScript ────────────────────────────────────────────
  const [xa, ya] = project(grid, MAP_BOX.west, MAP_BOX.north);
  const [xb, yb] = project(grid, MAP_BOX.east, MAP_BOX.south);
  const [ox, oy] = project(grid, lonOf(VIEW.x0), latOf(VIEW.y0));
  const [ox2, oy2] = project(grid, lonOf(VIEW.x0 + VIEW.w), latOf(VIEW.y0 + VIEW.h));
  const paths = comarcaPathsOn(grid);
  const cities = referenceCities();

  /*
   * Aquest element i els peus de sota porten `key` encara que no siguin una
   * llista: un element que el servidor passa per props a un component de
   * client hi arriba sense validar, i React demana la clau a la consola.
   */
  const fallback = (
    <div key="fallback" className="flex min-h-0 flex-1 flex-col">
      <svg
        viewBox={`${xa.toFixed(1)} ${ya.toFixed(1)} ${(xb - xa).toFixed(1)} ${(yb - ya).toFixed(1)}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={tr(lang,
          `Radar de precipitació sobre Catalunya a ${hourSpoken(frame.local)}`,
          `Radar de precipitación sobre Cataluña a ${hourSpoken(frame.local, 'es')}`)}
        className="min-h-0 w-full flex-1"
      >
        {nowcast ? (
          <image
            href={`/radar/p/i-${nowcast.time}.png`}
            x={ox} y={oy} width={ox2 - ox} height={oy2 - oy} preserveAspectRatio="none"
          />
        ) : tiles.map((tile) => (
          <image
            key={`${tile.x}_${tile.y}`}
            href={`/radar/t/${frame.time}/${grid.z}_${tile.x}_${tile.y}.png`}
            x={(tile.x - grid.x0) * grid.size}
            y={(tile.y - grid.y0) * grid.size}
            width={grid.size}
            height={grid.size}
          />
        ))}
        <g fill="none" strokeLinejoin="round">
          {paths.map((d, i) => (
            <path key={i} d={d} stroke="oklch(99% 0 0)" strokeWidth={0.6} opacity={0.6} />
          ))}
        </g>
        {cities.map((c) => {
          const [x, y] = project(grid, c.lon, c.lat);
          return (
            <g key={c.path}>
              <circle cx={x} cy={y} r={1.6} fill="oklch(99% 0 0)" />
              <text
                x={x + 5} y={y + 3.5}
                fontSize={11} fontWeight={600}
                fill="oklch(99% 0 0)"
                stroke="oklch(20% 0.02 250)" strokeWidth={2.4} paintOrder="stroke"
              >{placeName(c.nom, lang)}</text>
            </g>
          );
        })}
      </svg>
      <p className="p-3 text-[13px] text-[var(--muted)]">
        {t('L’última imatge del radar. Per moure el mapa, ampliar-lo i veure la seqüència, la temperatura i el vent cal JavaScript.',
          'La última imagen del radar. Para mover el mapa, ampliarlo y ver la secuencia, la temperatura y el viento hace falta JavaScript.')}
      </p>
    </div>
  );

  const ageMin = nowcast ? nowcast.ageMin : frame.time === data.lastObserved?.time ? data.ageMin : null;

  return (
    <article data-wide>
      <JsonLd data={graph(breadcrumbLd(trail, lang))} />

      <PageHero
        crumbs={trail}
        eyebrow={t('Radar de pluja', 'Radar de lluvia')}
        icon="rain"
        title={t('On plou ara mateix', 'Dónde llueve ahora mismo')}
        lead={lang === 'es' ? (
          <>
            Imagen del radar del {dateLong(frame.local, lang)}, a{' '}
            <strong className="tnum">{hourSpoken(frame.local, lang)}</strong>
            {ageMin != null && <>, {ago(ageMin, lang)}</>}.
            {nowcast && <>{' '}La barra sigue dos horas más: hacia dónde va la lluvia.</>}
            {' '}Puede mover el mapa y ampliarlo para ver dónde cae.
          </>
        ) : (
          <>
            Imatge del radar de {dateLong(frame.local)}, a{' '}
            <strong className="tnum">{hourSpoken(frame.local)}</strong>
            {ageMin != null && <>, {ago(ageMin)}</>}.
            {nowcast && <>{' '}La barra segueix dues hores més: cap on va la pluja.</>}
            {' '}Podeu moure el mapa i ampliar-lo per veure on cau.
          </>
        )}
      />

      <RadarMap
        lang={lang}
        frames={frames}
        nowcast={nowcast ? { time: nowcast.time } : null}
        tiles={{ z: grid.z, xy: tiles }}
        focus={focus}
        warnings={warnings}
        warningsOn={params.avisos === '1'}
        wind={air && windHour
          ? {
            width: air.width,
            height: air.height,
            box: air.box,
            hours: [{
              time: windHour.time,
              name: windHour.name,
              label: `${Number(windHour.iso.slice(11, 13))} h`,
              maxKmh: Math.round(windHour.maxMs * 3.6),
            }],
          }
          : null}
        colors={temps.colors}
        degrees={temps.degrees}
        observed={temps.observed}
        total={temps.total}
        range={temps.min != null && temps.max != null ? { min: temps.min, max: temps.max } : null}
        radarLegend={nowcast ? (
          <div key="radar">
            <RainLegend lang={lang} />
            <p className="mt-2">
              {t('Radar europeu OPERA, una imatge cada cinc minuts. Les dues hores següents són una previsió: l’última pluja, avançada segons com s’ha anat movent. És fiable la primera hora i orientativa després, i no pot veure les tempestes que encara no han nascut.',
                'Radar europeo OPERA, una imagen cada cinco minutos. Las dos horas siguientes son una previsión: la última lluvia, avanzada según se ha ido moviendo. Es fiable durante la primera hora y orientativa después, y no puede ver las tormentas que todavía no han nacido.')}
            </p>
          </div>
        ) : lang === 'es' ? (
          <p key="radar">
            Radar de {data.source}, una imagen cada diez minutos. Un píxel del radar
            son unos 460 metros: al acercarse, el mapa de debajo gana detalle y la
            lluvia se amplía.
          </p>
        ) : (
          <p key="radar">
            Radar de {data.source}, una imatge cada deu minuts. Un píxel del radar
            són uns 460 metres: acostant-s’hi, el mapa de sota guanya detall i la
            pluja s’amplia.
          </p>
        )}
        temperatureLegend={(
          <div key="temperatura">
            {temps.min != null && temps.max != null ? (
              <TemperatureLegend span={{ min: temps.min, max: temps.max }} lang={lang} />
            ) : null}
            {lang === 'es' ? (
            <p className="mt-2">
              La temperatura de cada municipio: el modelo corregido con las
              estaciones del Meteocat de alrededor. Los que no salen pintados no
              tienen dato.
              {temps.min != null && temps.max != null ? (
                <>
                  {' '}Ahora hay{' '}
                  <strong className="tnum text-[var(--ink-2)]">{num(temps.max - temps.min, 1)} grados</strong>{' '}
                  entre el más cálido y el más frío.
                </>
              ) : null}
            </p>
            ) : (
            <p className="mt-2">
              La temperatura de cada municipi: el model corregit amb les
              estacions del Meteocat del voltant. Els que no surten pintats no
              en tenen dada.
              {temps.min != null && temps.max != null ? (
                <>
                  {' '}Ara hi ha{' '}
                  <strong className="tnum text-[var(--ink-2)]">{num(temps.max - temps.min, 1)} graus</strong>{' '}
                  entre el més càlid i el més fred.
                </>
              ) : null}
            </p>
            )}
          </div>
        )}
        windLegend={windHour ? (lang === 'es' ? (
          <p key="vent">
            Cada hilo es una partícula que sigue el viento, y cuanto más marcado, más
            fuerza. <strong className="font-medium text-[var(--ink-2)]">Es viento
            previsto, no medido</strong>: el medido está en la ficha de cada lugar, con
            su estación y su hora.
          </p>
        ) : (
          <p key="vent">
            Cada fil és una partícula que segueix el vent, i com més marcat, més
            força. <strong className="font-medium text-[var(--ink-2)]">És vent
            previst, no mesurat</strong>: el mesurat és a la fitxa de cada lloc, amb
            la seva estació i la seva hora.
          </p>
        )) : null}
        warningsLegend={warnings ? (lang === 'es' ? (
          <p key="avisos" className="mt-2">
            Las manchas de color son los{' '}
            <Link href="/avisos">avisos oficiales de AEMET</Link> vigentes, por zona
            de Meteoalerta: dentro de una zona pintada, el aviso no distingue un pueblo
            de otro. Cuando una zona tiene más de uno, el color es el del más alto.
          </p>
        ) : (
          <p key="avisos" className="mt-2">
            Les taques de color són els{' '}
            <Link href="/avisos">avisos oficials de l’AEMET</Link> vigents, per zona
            de Meteoalerta: dins d’una zona pintada, l’avís no distingeix un poble
            d’un altre. Quan una zona en té més d’un, el color és el del més alt.
          </p>
        )) : null}
        fallback={fallback}
      />

      <Fold
        title={t('Què veu i què no veu un radar', 'Qué ve y qué no ve un radar')}
        summary={t('Gotes a l’aire, que no sempre són pluja a terra', 'Gotas en el aire, que no siempre son lluvia en el suelo')}
      >
        {lang === 'es' ? (
        <div className="card prose">
          <p>
            Un radar no mide la lluvia que llega al suelo: mide las gotas que
            hay <em>en el aire</em>, a unos cuantos centenares de metros
            de altura, y no siempre coinciden.
          </p>
          <p>
            <strong>En verano, ecos que no mojan.</strong> Con la capa baja
            seca, la lluvia se evapora antes de tocar el suelo: el radar pinta
            azul y en la calle no cae nada.
          </p>
          <p>
            <strong>En el Pirineo, valles ciegos.</strong> El relieve tapa el haz, y hay
            hondonadas que el radar no ve. Sin eco no quiere decir sin lluvia.
          </p>
          <p>
            <strong>En invierno, nieve y lluvia se confunden.</strong> Cuando los copos
            se funden justo por encima del suelo, el radar exagera la intensidad. Para
            saber si nevará, la cota de nieve de cada ficha es más fiable que esta
            imagen.
          </p>
        </div>
        ) : (
        <div className="card prose">
          <p>
            Un radar no mesura la pluja que arriba a terra: mesura les gotes que
            hi ha <em>a l&apos;aire</em>, a uns quants centenars de metres
            d&apos;altura, i no sempre coincideixen.
          </p>
          <p>
            <strong>A l&apos;estiu, ecos que no mullen.</strong> Amb la capa baixa
            seca, la pluja s&apos;evapora abans de tocar a terra: el radar pinta
            blau i al carrer no cau res.
          </p>
          <p>
            <strong>Al Pirineu, valls cegues.</strong> El relleu tapa el feix, i hi
            ha fondalades que el radar no veu. Sense eco no vol dir sense pluja.
          </p>
          <p>
            <strong>A l&apos;hivern, neu i pluja es confonen.</strong> Quan els flocs
            es fonen just per sobre del terra, el radar exagera la intensitat. Per
            saber si nevarà, la cota de neu de cada fitxa és més fiable que aquesta
            imatge.
          </p>
        </div>
        )}
      </Fold>
    </article>
  );
}
