import { NormalCard } from './NormalCard';
import { CivilPlans } from './CivilPlans';
import { notableDayOf } from '@/lib/climate-math';
import Link from '@/components/Link';
import { Meteogram } from './Meteogram';
import { WarningBanner } from './WarningBanner';
import { LocationHero } from './LocationHero';
import { HourStrip } from './HourStrip';
import { DailyList } from './DailyList';
import { DetailTiles } from './DetailTiles';
import { HourlyTable } from './HourlyTable';
import { SunMoon } from './SunMoon';
import { ClimateBlock } from './ClimateBlock';
import { RainBlock, lastWetDay } from './RainBlock';
import { Fold } from './Fold';
import { rainConditionsOf } from '@/lib/conditions';
import { AirQuality } from './AirQuality';
import { ComarcaCompare } from './ComarcaCompare';
import { Headline } from './Headline';
import { RainNearby } from './RainNearby';
import { WaterBlock } from './WaterBlock';
import { MeasuredAir } from './MeasuredAir';
import { SeaBlock } from './SeaBlock';
import { CameraBlock } from './CameraBlock';
import { ResortBlock } from './ResortBlock';
import { networkLabel, refApart, type Route } from '@/lib/routes';
import { aqiBand, aqiLabel } from '@/lib/air-variables';
import { tr, type Lang } from '@/lib/lang';
import { pushAlertsAvailable } from '@/lib/push-available';
import { gaugeName } from '@/lib/water';
import {
  aName, comarcaName, deComarca, deName, deNumber, int, monthName, num, placeName, signed,
} from '@/lib/format';
import { localClockHour, localNowHour, localToday } from '@/lib/weather';
import type {
  AirQuality as AirQualityData, Astronomy, CurrentConditions, LocationForecast, RainNearby as RainNearbyData,
  StationHistory, WarningGroup,
} from '@/lib/weather';
import type { ComarcaComparison } from '@/lib/comparison';
import type { DailyPoint } from '@/lib/forecast-types';
import type { Narrative } from '@/lib/narrative';
import type { WaterNearby } from '@/lib/water';
import type { NearestAirStation } from '@/lib/air-stations';
import type { SeaNearby } from '@/lib/sea';
import type { CameraNow } from '@/lib/cameras';
import { shareAboveSnowLine, type ResortNearby } from '@/lib/mountain';
import { stationByCodi, type Comarca, type Location } from '@/lib/territory';

/**
 * Una data a hora decimal local: les 14:30 de Madrid són 14,5.
 *
 * Passa per `sv-SE` amb la zona horària posada i no per `getHours()`, que dona
 * l'hora del servidor. A Vercel el servidor va en UTC, així que a l'agost el
 * cel del titular sortiria dues hores endarrerit: a les nou del vespre encara
 * seria de dia i a les set del matí encara seria de nit. Cap error, i un cel
 * equivocat dues hores segueix semblant un cel.
 */
function decimalHour(d: Date | null | undefined): number | null {
  if (!d) return null;
  const hm = d.toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(11, 16);
  const [h, m] = hm.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h + m / 60 : null;
}

/** 07:44 — l'hora de Madrid d'un instant, per a les línies de resum. */
function clock(d: Date | null | undefined): string | null {
  return d ? d.toLocaleTimeString('ca-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }) : null;
}

/** Les peces que hi són, separades per un punt volat. */
function joinBits(bits: Array<string | false | null | undefined>): string {
  return bits.filter(Boolean).join(' · ');
}

/** L'etiqueta d'una targeta, amb la seva icona. */
function CardLabel({ id, icon, children }: { id?: string; icon: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="card-label">
      {/* eslint-disable-next-line @next/next/no-img-element -- icona SVG de 2 kB */}
      <img src={`/icons/w/${icon}.svg`} width={22} height={22} alt="" />
      {children}
    </h2>
  );
}

function LinkChips({ items }: { items: Array<{ href: string; label: string; note?: string }> }) {
  return (
    <ul className="chips">
      {items.map((it) => (
        <li key={it.href}>
          <Link href={it.href}>
            {it.label}
            {it.note && <span className="tnum">{it.note}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  loc: Location;
  comarca: Comarca;
  breadcrumbs: Array<{ nom: string; path: string }>;
  current: CurrentConditions | null;
  forecast: LocationForecast | null;
  /**
   * Avisos vigents, ja agrupats.
   *
   * Agrupats i no crus: AEMET emet un fitxer per dia i per zona, i sense
   * agrupar-los una onada de calor de tres dies sortien tres targetes
   * gairebe identiques. El perque, a `groupWarnings()`.
   */
  warnings: WarningGroup[];
  astro: Astronomy | null;
  history: StationHistory | null;
  siblings: Location[];
  siblingsLabel: string;
  neighbours: Array<{ location: Location; distKm: number }>;
  neighboursLabel: string;
  description: string;
  /** Calidad del aire de la celda de 11 km que contiene el punto. */
  air: AirQualityData | null;
  /** Posición dentro de la comarca, ahora y este mes. */
  comparison: ComarcaComparison | null;
  /** El titular en catalán y las advertencias del día. */
  narrative: Narrative | null;
  /** Embalse, aforo y estado de sequía cercanos. Null cuando no hay nada que decir. */
  water: WaterNearby | null;
  /** La estación de la XVPCA más cercana, con su medida de ayer. */
  airStation: NearestAirStation | null;
  /** Playas del municipio y estado del mar. Null si no tiene costa. */
  sea: SeaNearby | null;
  /**
   * Cámaras de montaña a menos de 25 km, con imagen vigente.
   *
   * Vacío en casi todas las fichas: solo hay cámaras en siete estaciones del
   * Pirineu y en el Montsec.
   */
  cameras: Array<CameraNow & { distKm: number }>;
  /**
   * L'estació d'esquí més propera, si n'hi ha cap a menys de 30 km.
   *
   * Nul a la immensa majoria de les fitxes: només hi ha sis estacions.
   */
  resort: ResortNearby | null;
  /**
   * Itineraris senyalitzats que travessen la comarca.
   *
   * Per comarca i no per distància: un GR de dues-centes hores no té «una
   * distància» a un poble, hi passa o no hi passa.
   */
  routes: Route[];
  /** El radar, quan plou a prop o s'espera pluja. */
  rainNearby?: RainNearbyData | null;
  /** L'idioma de la pàgina. Els blocs fills el reben per props. */
  lang?: Lang;
}

/**
 * Els dies de la predicció, amb el d'avui corregit pel que l'estació ja ha
 * mesurat.
 *
 * El titular ja ho feia —Montblanc ensenyava «33,7°» amb «màx. 32°» a sota— i
 * la llista dels catorze dies no: la mateixa fitxa deia una màxima a dalt i
 * una altra a la fila d'«avui». Es calcula aquí un cop i en beuen tots tres
 * blocs. La màxima d'avui és, com a mínim, la que ja s'ha fet, i la lectura
 * d'ara també hi compta; igual la mínima, cap avall.
 *
 * Només si l'agregat és d'avui: passada la mitjanit, la instantània pot portar
 * encara els extrems del dia anterior.
 *
 * I de la predicció, **només les hores que queden**. Malgrat de Mar deia
 * «Mín. 5°» al vespre amb «aquesta matinada, la mínima ha estat de 6,2 °C» just
 * a sota: el 5 era el que el model posava a les set del matí, una hora que ja
 * havia passat i que l'estació ja havia mesurat. On l'estació mesura, el que ja
 * ha passat ho diu ella; el model només pot afegir les hores que vénen. Sense
 * `hourly`, o sense lectura d'una de les dues, el dia del model sencer.
 */
export function withObservedToday(
  daily: DailyPoint[], today: string, current: CurrentConditions | null,
  rest?: { hourly: Array<{ time: string; temperature: number | null }>; nowIso: string },
): DailyPoint[] {
  if (!current || current.aggregatesDay !== today) return daily;
  const t = current.temperatureAdjusted;
  const left = rest?.hourly
    .filter((h) => h.time.slice(0, 10) === today && h.time.slice(0, 13) >= rest.nowIso && h.temperature != null)
    .map((h) => h.temperature as number) ?? [];
  return daily.map((d) => {
    if (d.date !== today) return d;
    const fMax = current.todayMax != null && left.length ? Math.max(...left) : d.tMax;
    const fMin = current.todayMin != null && left.length ? Math.min(...left) : d.tMin;
    const maxs = [fMax, current.todayMax, t].filter((v): v is number => v != null);
    const mins = [fMin, current.todayMin, t].filter((v): v is number => v != null);
    return {
      ...d,
      tMax: maxs.length ? Math.max(...maxs) : null,
      tMin: mins.length ? Math.min(...mins) : null,
    };
  });
}

/** «Avui i demà hi suma +0,8 °C a la màxima, i la mínima es queda igual.» Un zero no es diu com a xifra. */
function biasNow(c: { tMax: number; tMin: number }, lang: Lang): string {
  const part = (v: number, ca: string, es: string) => (Math.abs(v) < 0.05 ? null : tr(lang,
    `${signed(v, 1, '°C')} a la ${ca}`, `${signed(v, 1, '°C')} a la ${es}`));
  const mx = part(c.tMax, 'màxima', 'máxima');
  const mn = part(c.tMin, 'mínima', 'mínima');
  if (mx && mn) return tr(lang, `Avui i demà hi suma ${mx} i ${mn}.`, `Hoy y mañana suma ${mx} y ${mn}.`);
  if (mx) return tr(lang, `Avui i demà hi suma ${mx}, i la mínima es queda igual.`, `Hoy y mañana suma ${mx}, y la mínima se queda igual.`);
  if (mn) return tr(lang, `Avui i demà hi suma ${mn}, i la màxima es queda igual.`, `Hoy y mañana suma ${mn}, y la máxima se queda igual.`);
  return tr(lang, 'Avui i demà no hi canvia res.', 'Hoy y mañana no cambia nada.');
}

export function LocationView({
  loc, comarca, breadcrumbs, current, forecast, warnings, astro, history,
  siblings, siblingsLabel, neighbours, neighboursLabel, description,
  air, comparison, narrative, water, airStation, sea, cameras, resort, routes, rainNearby, lang = 'ca',
}: Props) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  /*
   * La hora en curso dentro de la serie, para completar lo que la estación no
   * mide: UV, nubosidad, punto de rocío. El cálculo de la hora local vive en la
   * capa de datos: tiene una trampa —el separador de sv-SE es un espacio y las
   * series usan T— que hay que arreglar en un solo lugar.
   */
  const nowIso = localNowHour();
  const today = localToday();

  /*
   * La pluja acumulada surt de la sèrie que el bloc de clima ja té, més el que
   * l'estació ja ha mesurat avui i ahir. Ver `recent-rain.ts`.
   */
  const rain = history
    ? rainConditionsOf(history, today, current && {
      day: current.aggregatesDay, today: current.todayPrecip, yesterday: current.yesterdayPrecip,
    })
    : null;
  // La comarca se nombra con su artículo: és «l'Alt Camp», no «Alt Camp».
  const comarcaLabel = comarcaName(comarca.nom, lang);
  const nowHour = forecast?.hourly.find((h) => h.time.slice(0, 13) === nowIso) ?? forecast?.hourly[0] ?? null;
  const daily = forecast ? withObservedToday(forecast.daily, today, current, { hourly: forecast.hourly, nowIso }) : [];
  const todayPoint = daily.find((d) => d.date === today) ?? null;
  const tomorrowPoint = daily[daily.findIndex((d) => d.date === today) + 1] ?? null;
  // Si una lectura d'avui o d'ahir se surt del que és normal en aquestes dates. Ver `notableDayOf`.
  const notable = current?.stationExtremes && history?.station === current.station.codi
    ? notableDayOf(history.spreads, { day: current.aggregatesDay, ...current.stationExtremes })
    : null;

  return (
    /*
     * ── L'ordre d'aquesta pàgina ─────────────────────────────────────────────
     *
     * Redisseny «Cel», 29 de setembre de 2026. Tres parts:
     *
     *   1. El titular: el cel d'aquell lloc a tota l'amplada, el nom, la xifra
     *      d'ara i d'on surt.
     *   2. El que es consulta, seguit: el resum, les pròximes 24 hores i els
     *      catorze dies; i al costat —o a sota, al mòbil— les rajoles del
     *      detall d'ara i per què el temps d'aquí és diferent.
     *   3. Plegat, amb la xifra que el resumeix a la vista: el gràfic i la
     *      taula de 48 hores, l'aire, el mar, l'aigua, la pluja caiguda, el
     *      clima, la comarca, el sol i la lluna, els itineraris.
     *
     * El que ja no hi és: «Cap on va la pluja», el radar seguit de tres hores
     * de predicció. Es va treure a petició de l'usuari, com el futur de
     * `/radar`: el radar només ensenya passat i present, i on plourà ho diuen
     * les hores de sota, en mil·límetres.
     *
     * `data-wide` dona a `main` els 70 rem que necessiten les dues columnes.
     */
    <article data-wide>
      <LocationHero
        loc={loc}
        comarcaLabel={comarcaLabel}
        breadcrumbs={breadcrumbs}
        current={current}
        nowHour={nowHour}
        nowRadar={forecast?.nowRadar}
        today={todayPoint}
        hour={localClockHour()}
        sunriseH={decimalHour(astro?.sunrise)}
        sunsetH={decimalHour(astro?.sunset)}
        moonPhase={astro?.moon.phase ?? 0}
        rainWarned={narrative?.rainWarnedNow ?? false}
        lang={lang}
      />

      <WarningBanner warnings={warnings} lang={lang} />

      <div className="ficha-grid">
        <div className="ficha-col">
          {narrative && <Headline narrative={narrative} lang={lang} />}

          {/* Només hi és amb un pla del temps en alerta o emergència. */}
          <CivilPlans variant="fitxa" lang={lang} />

          {rainNearby && <RainNearby data={rainNearby} loc={loc} lang={lang} />}

          {forecast && forecast.hourly.length > 0 && (
            <section className="card" aria-labelledby="h-hores">
              <CardLabel id="h-hores" icon="clear-day">{t('Pròximes 24 hores', 'Próximas 24 horas')}</CardLabel>
              <HourStrip
                hourly={forecast.hourly}
                daily={forecast.daily}
                nowHour={nowIso}
                nowTemperature={current?.temperatureAdjusted ?? null}
                rainWarnings={narrative?.rainWarnings}
                lang={lang}
              />
              {/* El radar obre centrat aquí, amb el lloc marcat: d'on ve la pluja i cap on va. */}
              {!rainNearby && loc.lat != null && loc.lon != null && (
                <p className="card-foot">
                  <Link href={`/radar?lloc=${loc.path}`}>
                    {t('El radar al voltant', 'El radar alrededor')} {deName(loc.nom, lang)} ›
                  </Link>
                </p>
              )}
            </section>
          )}

          {forecast && forecast.daily.length > 0 && (
            <section className="card" aria-labelledby="h-dies">
              <CardLabel id="h-dies" icon="partly-cloudy-day">
                {tr(lang, `Els pròxims ${forecast.daily.length} dies`, `Los próximos ${forecast.daily.length} días`)}
              </CardLabel>
              <DailyList daily={daily} today={today} rainWarnings={narrative?.rainWarnings} lang={lang} />
              {/* Un enllaç i prou: el codi que subscriu viu a la seva pàgina, no a la fitxa. */}
              {pushAlertsAvailable() && (
                <p className="card-foot">
                  <Link href={`/avisos/alertes?lloc=${loc.path}`}>
                    {t('Avisos taronja i vermells al mòbil ›', 'Avisos naranjas y rojos en el móvil ›')}
                  </Link>
                </p>
              )}
            </section>
          )}
        </div>

        <div className="ficha-col">
          {notable && current && <NormalCard n={notable} stationName={current.station.nom} lang={lang} />}

          <DetailTiles
            current={current}
            nowHour={nowHour}
            today={todayPoint}
            tomorrow={tomorrowPoint}
            astro={astro}
            air={air}
            sea={sea}
            rain={rain}
            stationAltitude={current ? stationByCodi(current.station.codi)?.altitud ?? null : null}
            lang={lang}
          />

          {/* El lloc: l'altitud, el relleu i on queda dins la comarca, que és el
              que fa que aquí faci un temps diferent del poble del costat. */}
          {description && (
            <section className="card thesis" aria-labelledby="h-lloc">
              <CardLabel id="h-lloc" icon="thermometer">{t('El lloc', 'El lugar')}</CardLabel>
              <p>{description}</p>
              {loc.lat != null && loc.lon != null && (
                <p className="thesis-coords tnum">
                  {num(loc.lat, 3)} N · {num(loc.lon, 3)} E{loc.altitud != null && ` · ${int(loc.altitud)} m`}
                </p>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Rars —sis estacions d'esquí i vint-i-quatre càmeres— i molt visuals:
          quan hi són, van oberts i a tota l'amplada. */}
      {resort && (
        <section className="mt-8">
          <h2 className="mb-3 card-title">
            {resort.resort.name}{t(", l'estació d'esquí més propera", ', la estación de esquí más cercana')}
          </h2>
          <ResortBlock
            resort={resort.resort}
            stations={resort.stations}
            distKm={resort.resort.distKm}
            /*
             * La cota de neu ve de la predicció que aquesta fitxa ja té
             * carregada, i el desnivell del catàleg de pistes. A la pàgina de
             * neu això no hi és: caldria un tros de predicció per estació, i
             * són fins a dos megues cadascun per una frase.
             */
            snowShare={shareAboveSnowLine(
              forecast?.daily.find((d) => d.snowLevel != null)?.snowLevel ?? null,
              resort.resort.slopes,
            )}
            lang={lang}
          />
        </section>
      )}

      {cameras.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 card-title">
            {cameras.length === 1 ? t('Una càmera a prop', 'Una cámara cerca') : t('Càmeres a prop', 'Cámaras cerca')}
          </h2>
          <CameraBlock cameras={cameras} lang={lang} />
        </section>
      )}

      <div className="folds">
        <h2 className="card-title">{lang === 'es' ? `Más datos ${deName(loc.nom, lang)}` : `Més dades ${aName(loc.nom)}`}</h2>

        {/*
          * Les mateixes 48 hores, com a dibuix o com a xifres.
          *
          * El gràfic ensenya la forma i el marge de desacord entre models; la
          * taula, el que el gràfic no pot dir —sensació, humitat, UV, neu— hora
          * per hora. Les pestanyes són dos radios i dos panells amb `:checked`:
          * els panells han de ser `section` i la barra un `div`, perquè
          * `nth-of-type` compta per etiqueta i no per classe.
          */}
        {forecast && forecast.hourly.length > 0 && (
          <Fold
            id="48h"
            title={t('Gràfic i taula de 48 hores', 'Gráfico y tabla de 48 horas')}
            summary={joinBits([
              forecast.nModels > 1
                ? tr(lang, `Consens de ${forecast.nModels} models de predicció`, `Consenso de ${forecast.nModels} modelos de predicción`)
                : t('Un sol model de predicció', 'Un solo modelo de predicción'),
              forecast.altitudeCorrectionM != null && tr(
                lang,
                `corregit ${signed(forecast.altitudeCorrectionM, 0, 'm')} d'altitud`,
                `corregido ${signed(forecast.altitudeCorrectionM, 0, 'm')} de altitud`,
              ),
              forecast.biasCorrection && t('màximes i mínimes corregides amb les estacions', 'máximas y mínimas corregidas con las estaciones'),
            ])}
          >
            <div className="card">
              <div className="tabs">
                <input type="radio" name={`h-${loc.id}`} id={`h-${loc.id}-1`} defaultChecked />
                <input type="radio" name={`h-${loc.id}`} id={`h-${loc.id}-2`} />

                <div className="tablist mb-3 flex gap-5 border-b border-[var(--line-soft)] text-sm">
                  <label htmlFor={`h-${loc.id}-1`} className="pb-2">{t('Gràfic', 'Gráfico')}</label>
                  <label htmlFor={`h-${loc.id}-2`} className="pb-2">{t('Hora per hora', 'Hora a hora')}</label>
                </div>

                <section className="panel">
                  <Meteogram
                    hourly={forecast.hourly}
                    hours={48}
                    showSpread={forecast.nModels > 1}
                    nowHour={nowIso}
                    tableFor={`h-${loc.id}-2`}
                    lang={lang}
                  />
                  {narrative?.uncertainty && (
                    <p className="mt-2 measure text-xs leading-relaxed text-[var(--muted)]">
                      {narrative.uncertainty}
                    </p>
                  )}
                </section>

                <section className="panel scroll-x">
                  <HourlyTable
                    hourly={forecast.hourly}
                    hours={48}
                    today={today}
                    rainWarnings={narrative?.rainWarnings}
                    lang={lang}
                  />
                </section>
              </div>
            </div>
          </Fold>
        )}

        {(air || airStation) && (
          <Fold
            id="aire"
            title={t("Qualitat de l'aire", 'Calidad del aire')}
            summary={air?.aqi != null
              ? `${t('Índex europeu', 'Índice europeo')} ${air.aqi} · ${aqiLabel(aqiBand(air.aqi), lang)}`
              : t("Mesurada a l'estació més propera", 'Medida en la estación más cercana')}
          >
            {air && (
              <p className="mb-2 text-xs text-[var(--muted)]">{t('Model CAMS · cel·la de', 'Modelo CAMS · celda de')} {air.cellKm} km</p>
            )}
            {air && <AirQuality air={air} today={today} lang={lang} />}
            {/* La medida real debajo del modelo, y diciendo que es de ayer. */}
            {airStation && <MeasuredAir station={airStation} lang={lang} />}
          </Fold>
        )}

        {sea && (
          <Fold
            id="mar"
            title={t('El mar i les platges', 'El mar y las playas')}
            summary={joinBits([
              sea.now?.sst != null && `${t('Aigua a', 'Agua a')} ${num(sea.now.sst, 1)} °C`,
              sea.now?.waveHeight != null && t(`onada ${deNumber(num(sea.now.waveHeight, 1))} m`, `olas de ${num(sea.now.waveHeight, 1)} m`),
            ]) || undefined}
          >
            <SeaBlock sea={sea} nom={loc.nom} lang={lang} />
          </Fold>
        )}

        {water && (
          <Fold
            id="aigua"
            title={t('Embassaments i rius', 'Embalses y ríos')}
            summary={water.reservoir?.pct != null
              ? `${water.reservoir.name}, al ${num(water.reservoir.pct, 1)} %`
              : water.river?.flow != null
                ? `${gaugeName(water.river.name)}, ${num(water.river.flow, 2)} m³/s`
                : undefined}
          >
            <WaterBlock water={water} nom={loc.nom} lang={lang} />
          </Fold>
        )}

        {rain && current && (
          <Fold
            id="pluja"
            title={t('La pluja que ha caigut', 'La lluvia caída')}
            summary={tr(
              lang,
              `${num(rain.rain15, 1)} mm en 15 dies · últim dia de més de 5 mm: ${lastWetDay(rain)}`,
              `${num(rain.rain15, 1)} mm en 15 días · último día de más de 5 mm: ${lastWetDay(rain, lang)}`,
            )}
          >
            <RainBlock
              conditions={rain}
              station={current.station}
              stationHref={`/estacions/${current.station.codi}`}
              ytd={history?.rainProgress}
              lang={lang}
            />
          </Fold>
        )}

        {history && current && (
          <Fold
            id="clima"
            title={t('Clima i rècords', 'Clima y récords')}
            summary={history.monthProgress
              ? tr(
                lang,
                `Aquest ${monthName(Number(today.slice(5, 7)))}, ${signed(
                  Math.round((history.monthProgress.tMean - history.monthProgress.normal) * 10) / 10, 1, '°C',
                )} respecte dels mateixos dies d'altres anys`,
                `Este ${monthName(Number(today.slice(5, 7)), lang)}, ${signed(
                  Math.round((history.monthProgress.tMean - history.monthProgress.normal) * 10) / 10, 1, '°C',
                )} respecto a los mismos días de otros años`,
              )
              : tr(
                lang,
                `Rècords i normals de l'estació ${deName(current.station.nom)}`,
                `Récords y normales de la estación ${deName(current.station.nom, lang)}`,
              )}
          >
            <ClimateBlock
              history={history}
              station={current.station}
              month={Number(today.slice(5, 7))}
              today={today}
              stationHref={`/estacions/${current.station.codi}`}
              dryStreak={rain?.dryStreak}
              lang={lang}
            />
          </Fold>
        )}

        {comparison && (
          <Fold
            id="comarca"
            title={tr(lang, `Com queda dins ${deComarca(comparison.comarca.nom)}`, `Cómo queda dentro ${deComarca(comparison.comarca.nom, lang)}`)}
            summary={comparison.now
              ? (Math.abs(comparison.now.vsMedian) < 0.3
                ? t('Ara, pràcticament igual que la mediana de la comarca', 'Ahora, prácticamente igual que la mediana de la comarca')
                : tr(
                  lang,
                  `Ara, ${signed(comparison.now.vsMedian, 1, '°C')} respecte de la mediana de la comarca`,
                  `Ahora, ${signed(comparison.now.vsMedian, 1, '°C')} respecto a la mediana de la comarca`,
                ))
              : undefined}
          >
            <ComarcaCompare cmp={comparison} nom={loc.nom} lang={lang} />
          </Fold>
        )}

        {astro && (
          <Fold
            id="sol"
            title={t('Sol i lluna', 'Sol y luna')}
            summary={joinBits([
              clock(astro.sunrise) && `${t('Surt a les', 'Sale a las')} ${clock(astro.sunrise)}`,
              clock(astro.sunset) && `${t('es pon a les', 'se pone a las')} ${clock(astro.sunset)}`,
              astro.moon.name.toLowerCase(),
            ])}
          >
            <SunMoon astro={astro} lang={lang} />
          </Fold>
        )}

        {routes.length > 0 && (
          <Fold
            id="itineraris"
            title={tr(lang, `Itineraris senyalitzats ${deComarca(comarca.nom)}`, `Rutas señalizadas ${deComarca(comarca.nom, lang)}`)}
            summary={tr(
              lang,
              `${routes.length} ${routes.length === 1 ? 'itinerari passa' : 'itineraris passen'} per la comarca`,
              `${routes.length} ${routes.length === 1 ? 'ruta pasa' : 'rutas pasan'} por la comarca`,
            )}
          >
            <ul className="grid list-none gap-2 p-0 sm:grid-cols-2">
              {routes.map((r) => (
                <li key={r.slug}>
                  <Link href={`/senderisme/rutes/${r.slug}`} className="card block no-underline">
                    <span className="text-sm font-medium text-[var(--ink)]">{r.name}</span>
                    <span className="block text-xs text-[var(--muted)]">
                      {[
                        refApart(r),
                        networkLabel(r.network, lang),
                        `${num(r.km, 1)} km`,
                        r.minM != null && r.maxM != null && `${int(r.minM)}–${int(r.maxM)} m`,
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-[var(--muted)]">
              {t("Traçats d'OpenStreetMap (ODbL).", 'Trazados de OpenStreetMap (ODbL).')}{' '}
              <Link href="/senderisme/rutes" className="text-[var(--ink-2)]">{t('Tots els itineraris', 'Todas las rutas')}</Link>.
            </p>
          </Fold>
        )}
      </div>

      {siblings.length > 0 && (
        <section className="mt-10">
          <h2 className="mb-3 card-title">{siblingsLabel}</h2>
          <LinkChips items={siblings.map((s) => ({
            href: s.path, label: placeName(s.nom, lang), note: s.altitud != null ? `${int(s.altitud)} m` : undefined,
          }))} />
        </section>
      )}

      {neighbours.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 card-title">{neighboursLabel}</h2>
          <LinkChips items={neighbours.map((n) => ({
            href: n.location.path, label: placeName(n.location.nom, lang), note: `${n.distKm.toFixed(0)} km`,
          }))} />
        </section>
      )}

      {/*
        Només quan hi ha consens. Nou de cada deu fitxes porten un sol model
        —ver `PLAN_BY_TIER` al worker de predicció— i allà la capçalera del
        gràfic ja diu «Un sol model de predicció»: parlar al peu del pes dels
        models en «aquest consens» contradeia la mateixa pàgina.
      */}
      {/*
        D'on surt la màxima i la mínima: el model, corregit amb el que s'ha
        equivocat a les estacions. Es diu quant i amb quina estació, com la
        temperatura d'ara. El mètode és a `daily-bias.ts`.
      */}
      {forecast?.biasCorrection && (
        <p className="mt-10 text-xs leading-relaxed text-[var(--muted)]">
          {t(
            `La màxima i la mínima de cada dia, i les hores amb elles, van corregides amb el que el model s'ha equivocat els últims 30 dies, a la mateixa antelació, a les estacions de la XEMA del voltant; la que més hi pesa és ${forecast.biasCorrection.nearest.nom}, a ${num(forecast.biasCorrection.nearest.km, 0)} km. ${biasNow(forecast.biasCorrection, 'ca')} Les pròximes hores parteixen, a més, de la temperatura d'ara.`,
            `La máxima y la mínima de cada día, y las horas con ellas, están corregidas con lo que el modelo se ha equivocado los últimos 30 días, con la misma antelación, en las estaciones de la XEMA de alrededor; la que más pesa es ${forecast.biasCorrection.nearest.nom}, a ${num(forecast.biasCorrection.nearest.km, 0)} km. ${biasNow(forecast.biasCorrection, 'es')} Las próximas horas parten, además, de la temperatura de ahora.`,
          )}{' '}
          <Link href="/dades/encert" className="underline decoration-1 underline-offset-2">
            {t('Quant encerta', 'Cuánto acierta')}
          </Link>
        </p>
      )}
      {forecast && !forecast.skillWeighted && forecast.nModels > 1 && (
        <p className="mt-10 text-xs leading-relaxed text-[var(--muted)]">
          {t(
            'Els models pesen igual en aquest consens: cap no compta més que un altre pel que hagi encertat abans.',
            'Los modelos pesan igual en este consenso: ninguno cuenta más que otro por lo que haya acertado antes.',
          )}
        </p>
      )}
    </article>
  );
}
