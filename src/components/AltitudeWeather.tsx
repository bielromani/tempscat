import Link from '@/components/Link';
import { NextHours } from '@/components/NextHours';
import { Section } from '@/components/PageHero';
import { WeatherIcon } from '@/components/WeatherIcon';
import { snowLevelFrom } from '@/lib/forecast-merge';
import { ago, dateShort, deName, fromDirection, int, num, placeName, relativeDayTiny, temp } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { liftTemp } from '@/lib/lift-temp';
import { shareAboveSnowLine } from '@/lib/mountain';
import { temperatureColor, temperatureInk } from '@/lib/scales';
import type { Location } from '@/lib/territory';
import { msToKmh, windCardinal } from '@/lib/variables';
import { currentFor, forecastFor, localNowHour, localToday } from '@/lib/weather';
import { codeLabel, weatherCode } from '@/lib/weather-codes';

/**
 * El temps a una altitud que no és la de cap poble: ara, hora a hora i els
 * dies. La fan servir els itineraris, amb el seu punt més alt, i els cims.
 */

/** L'etiqueta d'una targeta, amb la seva icona. */
function CardLabel({ id, icon, children }: { id: string; icon: string; children: React.ReactNode }) {
  return (
    <h3 id={id} className="card-label">
      {/* eslint-disable-next-line @next/next/no-img-element -- icona SVG de 2 kB */}
      <img src={`/icons/w/${icon}.svg`} width={22} height={22} alt="" />
      {children}
    </h3>
  );
}

export async function AltitudeWeather({ base, altM, minM = null, title, lang }: {
  /** El lloc que fa la predicció. */
  base: Location;
  altM: number;
  /** La cota de baix, per dir quina part queda nevada. Un cim no en té. */
  minM?: number | null;
  title?: string;
  lang: Lang;
}) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const forecast = await forecastFor(base);
  const today = localToday();

  const days = (forecast?.daily ?? []).slice(0, 7);

  /*
   * La cota de neu de cada dia, **també quan a la vall plou**.
   *
   * El resum diari només la porta els dies que el punt de predicció rep neu, i
   * aquest punt és el poble de baix: un dia de pluja a 900 m amb la isozero a
   * 1.800, a dalt d'un itinerari de 2.400 hi neva, i la columna deia «—». Amb
   * la sèrie horària —cinc dies— es calcula igual, sobre les hores amb
   * precipitació. Un dia sec no en té, i es diu.
   */
  const snowLevelOf = (d: (typeof days)[number]): number | null => {
    if (d.snowLevel != null) return d.snowLevel;
    const wet = (forecast?.hourly ?? []).filter((h) => h.time.startsWith(d.date) && (h.precipitation ?? 0) >= 0.1);
    return wet.length ? snowLevelFrom(wet) : null;
  };
  const current = base ? await currentFor(base) : null;
  const nowHour = localNowHour();
  const up: number = altM;

  /*
   * La sèrie horària, amb la temperatura pujada a la cota de l'itinerari.
   *
   * Es corregeix **només la temperatura**, amb la isozero (`lift-temp.ts`). La pluja,
   * la ratxa i el cel es queden els del punt de predicció: una tempesta no
   * canvia d'hora perquè es pugin vuit-cents metres, però el vent en una carena
   * s'accelera per la forma del terreny i no hi ha cap número honest per
   * multiplicar-lo. El peu de la targeta ho diu.
   *
   * La sensació tèrmica es buida a posta: la seva fórmula porta humitat i
   * radiació, i pujar-hi només la temperatura donaria una xifra que no és ni
   * la d'aquí ni la de dalt.
   */
  const hourlyUp = base
    ? (forecast?.hourly ?? []).map((h, i) => ({
      ...h,
      temperature: liftTemp(h.temperature, base.altitud, up, h.freezingLevel, forecast!.rawTemps?.[i]),
      apparent: null,
    }))
    : [...(forecast?.hourly ?? [])];

  /*
   * La temperatura d'ara, a dalt — i «ara» amb rellotge.
   *
   * La XEMA va de 45 a 65 minuts enrere, així que per sota de 90 una lectura és
   * la d'ara i prou. Passades sis hores no explica com està la muntanya i no
   * s'ensenya: els propers dies ja hi són a sota.
   *
   * Sense aquesta comprovació, amb la instantània aturada la fitxa deia «27 °C
   * ara, a dalt» damunt d'una mesura de feia cinc dies. El número era el que hi
   * havia; la paraula «ara» era falsa.
   */
  const NOW_MIN = 90;
  const SHOW_HOURS = 6;
  const fresh = current != null && current.ageMin <= SHOW_HOURS * 60;
  const isNow = current != null && current.ageMin <= NOW_MIN;
  /*
   * Hores que queden per davant dins de la sèrie.
   *
   * `NextHours` no dibuixa res amb menys de dues, i sense comprovar-ho la fitxa
   * escrivia el títol «Hora a hora» i el seu peu damunt del no-res. Passa al
   * final de la finestra de 120 hores, i amb una instantània aturada, sempre.
   */
  const aheadHours = hourlyUp.filter((h) => h.time.slice(0, 13) >= nowHour).length;

  const nowUp = fresh && current && base
    ? liftTemp(
      current.temperatureAdjusted ?? current.temperature, base.altitud, up,
      forecast?.hourly.find((h) => h.time.slice(0, 13) === nowHour)?.freezingLevel ?? null,
    )
    : null;
  // L'hora en curs és la mateixa xifra que la d'ara: sense això, l'una deia 4 °C i l'altra 2.
  if (isNow && nowUp != null) {
    const k = hourlyUp.findIndex((h) => h.time.slice(0, 13) === nowHour);
    if (k >= 0) hourlyUp[k] = { ...hourlyUp[k], temperature: nowUp };
  }
  /*
   * La màxima i la mínima a dalt, de les mateixes hores. Els dies que ja no en
   * tenen prou —de cinc dies enllà— porten el resum de la vall, pujat amb el
   * gradient.
   */
  const spanUp = (d: (typeof days)[number]) => {
    const ts = hourlyUp.filter((h) => h.time.startsWith(d.date)).map((h) => h.temperature).filter((v): v is number => v != null);
    return ts.length >= 22
      ? { hi: Math.max(...ts), lo: Math.min(...ts) }
      : {
        hi: base ? liftTemp(d.tMax, base.altitud, up, null) : null,
        lo: base ? liftTemp(d.tMin, base.altitud, up, null) : null,
      };
  };
  if (nowUp == null && days.length === 0 && aheadHours < 2) return null;
  return (
        <Section id="temps" title={title ?? t(`El temps a ${int(altM)} m`, `El tiempo a ${int(altM)} m`)}>
          <div className="space-y-3">
            {current && nowUp != null && (
              <section className="card" aria-labelledby="h-ara">
                <CardLabel id="h-ara" icon="thermometer">
                  {isNow
                    ? t('Ara, a dalt', 'Ahora, arriba')
                    : t(`A dalt, ${ago(current.ageMin)}`, `Arriba, ${ago(current.ageMin, lang)}`)}
                </CardLabel>
                <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
                  <p className="tnum text-5xl font-semibold leading-none tracking-tight text-[var(--ink)] sm:text-6xl">
                    {temp(nowUp, 0)}
                  </p>
                  <ul className="space-y-1 text-[15px] text-[var(--ink-2)]">
                    {/* La del lloc de sortida, que és d'on es corregeix la de dalt. */}
                    {(current.temperatureAdjusted ?? current.temperature) != null && (
                      <li>
                        <span className="tnum font-medium text-[var(--ink)]">{temp(current.temperatureAdjusted ?? current.temperature, 0)}</span>{' '}
                        a {int(base.altitud ?? 0)} m
                      </li>
                    )}
                    {current.windSpeed != null && (
                      <li>
                        {t('Vent a l’estació:', 'Viento en la estación:')} <span className="tnum font-medium text-[var(--ink)]">{int(msToKmh(current.windSpeed))} km/h</span>
                        {current.windDirection != null && ` ${fromDirection(windCardinal(current.windDirection), lang)}`}
                      </li>
                    )}
                    {current.humidity != null && (
                      <li><span className="tnum font-medium text-[var(--ink)]">{int(current.humidity)} %</span> {t("d'humitat", 'de humedad')}</li>
                    )}
                  </ul>
                </div>
                {lang === 'es' ? (
                  <p className="source">
                    {current.estimate
                      ? <>La temperatura es la del modelo, corregida con las estaciones de alrededor; el viento y la humedad, de la estación {deName(current.station.nom, lang)}, a{' '}</>
                      : <>Medido en la estación {deName(current.station.nom, lang)}, a{' '}</>}
                    {num(current.station.distKm, 1)} km{isNow ? `, ${ago(current.ageMin, lang)}` : ''}.
                    {current.provisional && ' Dato provisional.'} La temperatura de arriba está
                    llevada, con la cota de isocero de la predicción, hasta los {int(altM)} m:
                    es una corrección de altura, no una medida de allí.
                  </p>
                ) : (
                  <p className="source">
                    {current.estimate
                      ? <>La temperatura és la del model, corregida amb les estacions del voltant; el vent i la humitat, de l&apos;estació {deName(current.station.nom)}, a{' '}</>
                      : <>Mesurat a l&apos;estació {deName(current.station.nom)}, a{' '}</>}
                    {num(current.station.distKm, 1)} km{isNow ? `, ${ago(current.ageMin)}` : ''}.
                    {current.provisional && ' Dada provisional.'} La temperatura de dalt està
                    portada, amb la isozero de la predicció, fins als {int(altM)} m:
                    és una correcció d&apos;altura, no una mesura d&apos;allà.
                  </p>
                )}
              </section>
            )}

            {/* ── Hora a hora, que és el que decideix a quina hora se surt ── */}
            {aheadHours >= 2 && (
              <section className="card" aria-labelledby="h-hores">
                <CardLabel id="h-hores" icon="clear-day">Hora a hora</CardLabel>
                <NextHours hourly={hourlyUp} nowHour={nowHour} models={forecast?.models.length ?? 1} id="dalt" lang={lang} />
                {lang === 'es' ? (
                  <p className="source">
                    La temperatura es la de {int(altM)} m, subida desde el punto de predicción
                    <> —<Link href={base.path} className="text-[var(--ink-2)]">{placeName(base.nom, lang)}</Link>, a {int(base.altitud ?? 0)} m—</>; la lluvia y el viento son los de allí, sin subir.
                  </p>
                ) : (
                  <p className="source">
                    La temperatura és la de {int(altM)} m, pujada des del punt de predicció
                    <> —<Link href={base.path} className="text-[var(--ink-2)]">{base.nom}</Link>, a {int(base.altitud ?? 0)} m—</>; la pluja i el vent són els d&apos;allà, sense pujar.
                  </p>
                )}
              </section>
            )}

            {days.length > 0 && (
              <section className="card" aria-labelledby="h-dies">
                <CardLabel id="h-dies" icon="partly-cloudy-day">
                  {t(`Els pròxims ${days.length} dies`, `Los próximos ${days.length} días`)}
                </CardLabel>
                <div className="scroll-x">
                  <table className="data-table [&_td.num]:whitespace-nowrap">
                    <thead>
                      <tr>
                        <th scope="col">{t('Dia', 'Día')}</th>
                        <th scope="col">{t('Cel', 'Cielo')}</th>
                        <th scope="col" className="num">{t('A dalt', 'Arriba')}</th>
                        <th scope="col" className="num">{t('Pluja', 'Lluvia')}</th>
                        <th scope="col" className="num">{t('Cota de neu', 'Cota de nieve')}</th>
                        <th scope="col" className="num">{t('Ratxa a la vall', 'Racha en el valle')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {days.map((d) => {
                        const { hi, lo } = spanUp(d);
                        const snowLevel = snowLevelOf(d);
                        const share = minM != null && minM < altM ? shareAboveSnowLine(snowLevel, { minM, maxM: altM }) : null;
                        return (
                          <tr key={d.date}>
                            <td className="whitespace-nowrap">
                              <span className="font-medium text-[var(--ink)]">{relativeDayTiny(d.date, today, lang)}</span>
                              <span className="block text-xs text-[var(--muted)]">{dateShort(d.date, lang)}</span>
                            </td>
                            <td>
                              <span className="flex items-center gap-2">
                                <WeatherIcon code={d.weatherCode} size={30} decorative />
                                <span className="text-[13px]">
                                  {d.weatherCode != null ? codeLabel(weatherCode(d.weatherCode), lang) : '—'}
                                </span>
                              </span>
                            </td>
                            <td className="num">
                              {hi != null ? (
                                <span
                                  className="temp-pill"
                                  style={{ background: temperatureColor(hi), color: temperatureInk(hi) }}
                                >
                                  {temp(hi, 0)}
                                </span>
                              ) : '—'}
                              <span className="ml-2 text-[var(--muted)]">{temp(lo, 0)}</span>
                            </td>
                            {/* Sense mil·límetres però amb probabilitat, es diu la
                                probabilitat i prou: «—3 %» no vol dir res. */}
                            <td className="num">
                              {d.precipitation > 0 ? (
                                <>
                                  <span className="text-[var(--ink)]">{num(d.precipitation, 1)} mm</span>
                                  {d.precipProbability > 0 && (
                                    <span className="block text-xs text-[var(--muted)]">
                                      {int(d.precipProbability)} %
                                    </span>
                                  )}
                                </>
                              ) : d.precipProbability > 0 ? (
                                <span className="text-xs text-[var(--muted)]">
                                  {int(d.precipProbability)} {t('% de possibilitat', '% de probabilidad')}
                                </span>
                              ) : '—'}
                            </td>
                            <td className="num">
                              {snowLevel != null ? (
                                <>
                                  {int(snowLevel)} m
                                  {share != null && share > 0 && (
                                    <span className="block text-xs text-[var(--muted)]">
                                      {share === 100
                                        ? t('tot nevat', 'todo nevado')
                                        : t(`${share} % de dalt`, `${share} % de la parte alta`)}
                                    </span>
                                  )}
                                </>
                              ) : d.precipitation === 0 && d.precipProbability < 20 ? (
                                <span className="text-xs text-[var(--muted)]">{t('sense precipitació', 'sin precipitación')}</span>
                              ) : '—'}
                            </td>
                            <td className="num">
                              {d.gustMax != null ? `${int(msToKmh(d.gustMax))} km/h` : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {lang === 'es' ? (
                  <p className="source">
                    «Arriba» es la máxima y la mínima a {int(altM)} m. La racha es la del punto
                    de predicción, a {int(base.altitud ?? 0)} m, y <strong>no</strong> está subida:
                    en una cresta el viento se acelera por la forma del terreno, y cuánto no lo
                    dice la predicción del valle. La cota de nieve indica por encima de qué altura la
                    precipitación llega en forma de nieve, no cuánta se acumula.
                  </p>
                ) : (
                  <p className="source">
                    «A dalt» és la màxima i la mínima a {int(altM)} m. La ratxa és la del punt
                    de predicció, a {int(base.altitud ?? 0)} m, i <strong>no</strong> està pujada:
                    en una carena el vent s&apos;accelera per la forma del terreny, i quant no ho
                    diu la predicció de la vall. La cota de neu diu per damunt de quina altura la
                    precipitació arriba en forma de neu, no quanta se n&apos;acumula.
                  </p>
                )}
              </section>
            )}
          </div>
        </Section>
  );
}
