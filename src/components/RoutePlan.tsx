import Link from '@/components/Link';
import { ElevationProfile } from '@/components/ElevationProfile';
import { WeatherIcon } from '@/components/WeatherIcon';
import { Section } from '@/components/PageHero';
import { capFirst, hourSpoken, int, num, placeName, relativeDay, temp } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { addHours, ticks, type Moment, type Walk } from '@/lib/route-walk';
import { START_HOURS, planDays, type RoutePlan as Plan } from '@/lib/route-weather';
import { hoursText, type Route } from '@/lib/routes';
import { temperatureColor, temperatureInk } from '@/lib/scales';
import { msToKmh } from '@/lib/variables';
import { phenomenonName } from '@/lib/warning-labels';

/**
 * «Si surto dissabte a les 8»: el temps de cada punt a l'hora de passar-hi.
 *
 * ## Formularis i no enllaços
 *
 * Cada sortida és una adreça, i cada adreça que es pogués seguir la seguirien
 * els robots: 683 itineraris per cinc dies per quinze hores. Un formulari no el
 * segueix ningú, funciona sense JavaScript i deixa una adreça que es pot
 * compartir.
 */

/** El rellotge arrodonit al quart: una hora de pas calculada no té minuts. */
function clock(iso: string, lang: Lang): string {
  const min = Number(iso.slice(14, 16));
  return hourSpoken(addHours(iso, (Math.round(min / 15) * 15 - min) / 60), lang);
}

const kmAt = (p: Moment) => num(p.km, p.km < 10 ? 1 : 0);

function Pill({ t }: { t: number | null }) {
  return t == null ? <>—</> : (
    <span className="temp-pill" style={{ background: temperatureColor(t), color: temperatureInk(t) }}>{temp(t, 0)}</span>
  );
}

/** Quina pluja, en paraules. Sense pluja del model, la probabilitat si és prou alta. */
function rainText(w: Walk, lang: Lang): string {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  if (w.firstRain) {
    const p = w.firstRain;
    const where = p === w.points[0]
      ? t('des de la sortida', 'desde la salida')
      : t(`cap a ${clock(p.at, 'ca')}, al km ${kmAt(p)} i a ${int(p.alt)} m`, `hacia ${clock(p.at, 'es')}, en el km ${kmAt(p)} y a ${int(p.alt)} m`);
    const what = w.storm ? t('tempesta', 'tormenta') : w.firstSnow === p ? t('neu', 'nieve') : t('pluja', 'lluvia');
    return t(`Hi pot caure ${what} ${where}: ${num(w.mm, 1)} mm en tota la sortida.`, `Puede caer ${what} ${where}: ${num(w.mm, 1)} mm en toda la salida.`);
  }
  return w.maxProb >= 30
    ? t(`El model no hi posa pluja, però la probabilitat arriba al ${int(w.maxProb)} %.`, `El modelo no pone lluvia, pero la probabilidad llega al ${int(w.maxProb)} %.`)
    : t("No s'hi espera pluja.", 'No se espera lluvia.');
}

function Extreme({ label, p, lang }: { label: string; p: Moment; lang: Lang }) {
  return (
    <div className="rounded-2xl border border-[var(--line-soft)] px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{label}</p>
      <p className="tnum mt-1 text-3xl font-semibold text-[var(--ink)]">{temp(p.t, 0)}</p>
      <p className="mt-1 text-[14px] text-[var(--ink-2)]">
        {tr(lang,
          `A ${int(p.alt)} m, al km ${kmAt(p)}, cap a ${clock(p.at, 'ca')}`,
          `A ${int(p.alt)} m, en el km ${kmAt(p)}, hacia ${clock(p.at, 'es')}`)}
      </p>
    </div>
  );
}

function Warnings({ plan, lang }: { plan: Plan; lang: Lang }) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  if (!plan.warnings.length) return null;
  const levels = new Map<string, Set<string>>();
  for (const w of plan.warnings) {
    if (!levels.has(w.level)) levels.set(w.level, new Set());
    levels.get(w.level)!.add(phenomenonName(w.phenomenon, lang).toLowerCase());
  }
  const es: Record<string, string> = { groc: 'amarillo', taronja: 'naranja', vermell: 'rojo' };
  const ca = plan.stages
    ? t('En algun punt del recorregut, aquell dia:', 'En algún punto del recorrido, ese día:')
    : t('A la zona, durant la sortida:', 'En la zona, durante la salida:');
  return (
    <p className="mt-3 rounded-2xl border border-[var(--line)] px-4 py-3 text-[15px] font-medium text-[var(--ink)]">
      {ca}{' '}
      {[...levels].map(([l, set]) => t(`avís ${l} per ${[...set].join(', ')}`, `aviso ${es[l] ?? l} por ${[...set].join(', ')}`)).join('; ')}.{' '}
      <Link href="/avisos" className="text-[var(--accent)]">{t('Els avisos ›', 'Los avisos ›')}</Link>
    </p>
  );
}

const SELECT = 'rounded-xl border border-[var(--line)] bg-[var(--paper)] px-3 py-2 text-[15px] text-[var(--ink)]';
const BUTTON = 'rounded-xl bg-[var(--accent)] px-4 py-2 text-[15px] font-semibold text-[#0b1220]';

export function RoutePlan({ plan, route, today, lang }: { plan: Plan; route: Route; today: string; lang: Lang }) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const action = `/senderisme/rutes/${route.slug}#sortida`;
  const day = (iso: string) => relativeDay(iso.slice(0, 10), today, lang);
  const from = route.from && route.to && route.from !== route.to ? [route.from, route.to] : null;
  const direction = (
    <label className="text-[14px] text-[var(--ink-2)]">
      <span className="mb-1 block">{t('Sentit', 'Sentido')}</span>
      <select name="sentit" defaultValue={plan.reversed ? 'invers' : ''} className={SELECT}>
        <option value="">{from ? `${placeName(from[0], lang)} → ${placeName(from[1], lang)}` : t('El del traçat', 'El del trazado')}</option>
        <option value="invers">{from ? `${placeName(from[1], lang)} → ${placeName(from[0], lang)}` : t('A la inversa', 'A la inversa')}</option>
      </select>
    </label>
  );

  // ── Els de més d'un dia, per trams ───────────────────────────────────────
  if (plan.stages) {
    const { rows, days } = plan.stages;
    return (
      <Section id="sortida" title={t('El temps de cada tram', 'El tiempo de cada tramo')}>
        <div className="card">
          <form action={action} method="get" className="flex flex-wrap items-end gap-3">
            <label className="text-[14px] text-[var(--ink-2)]">
              <span className="mb-1 block">{t('Dia', 'Día')}</span>
              <select name="dia" defaultValue={plan.stages.day} className={SELECT}>
                {days.map((d) => <option key={d} value={d}>{capFirst(day(d))}</option>)}
              </select>
            </label>
            {direction}
            <button type="submit" className={BUTTON}>{t('Mostra', 'Mostrar')}</button>
          </form>
          <Warnings plan={plan} lang={lang} />
          <div className="scroll-x mt-4">
            <table className="data-table max-sm:text-[13px] max-sm:[&_td]:px-1 max-sm:[&_th]:px-1 [&_td.num]:whitespace-nowrap">
              <thead>
                <tr>
                  <th scope="col">{t('Tram', 'Tramo')}</th>
                  <th scope="col">{t('Cel', 'Cielo')}</th>
                  <th scope="col" className="num">{t('Temperatura', 'Temperatura')}</th>
                  <th scope="col" className="num">{t('Pluja', 'Lluvia')}</th>
                  <th scope="col" className="num">{t('Ratxa', 'Racha')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.fromKm}>
                    <td>
                      <span className="tnum whitespace-nowrap font-medium text-[var(--ink)]">km {int(r.fromKm)}–{int(r.toKm)}</span>
                      <span className="block text-xs text-[var(--muted)]">
                        {t('prop de', 'cerca de')} {placeName(r.place, lang)} · {int(r.lo)}–{int(r.hi)} m
                      </span>
                    </td>
                    <td><WeatherIcon code={r.span.code} lang={lang} size={30} /></td>
                    <td className="num">
                      <Pill t={r.span.min} /> <Pill t={r.span.max} />
                    </td>
                    <td className="num">
                      {r.span.mm > 0 ? `${num(r.span.mm, 1)} mm` : r.span.prob >= 20 ? `${int(r.span.prob)} %` : '—'}
                      {r.span.snowFrom != null && (
                        <span className="block text-xs text-[var(--muted)]">{t('neu des de', 'nieve desde')} {int(r.span.snowFrom)} m</span>
                      )}
                    </td>
                    <td className="num">{r.span.gust != null ? `${int(msToKmh(r.span.gust))} km/h` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="source">
            {t(
              'Trams d’unes set hores de caminar. La temperatura va de la més baixa a la més alta que s’hi pot trobar entre les 8 i les 20 h, comptant el punt més alt i el més baix. El vent és el de la zona: a les carenes pot bufar molt més fort.',
              'Tramos de unas siete horas de marcha. La temperatura va de la más baja a la más alta que se puede encontrar entre las 8 y las 20 h, contando el punto más alto y el más bajo. El viento es el de la zona: en las crestas puede soplar mucho más fuerte.',
            )}
          </p>
        </div>
      </Section>
    );
  }

  const w = plan.walk;
  if (!w) return null;
  const every = w.hours > 8 ? 2 : w.hours < 2 ? 0.5 : 1;
  const rows = ticks(w, plan.times, every);
  const isBest = plan.best === w.start;
  const sameTemp = w.coldest?.t != null && w.warmest?.t != null && Math.round(w.coldest.t) === Math.round(w.warmest.t);
  const snowLine = w.firstSnow?.snowLevel ?? null;

  return (
    <Section id="sortida" title={t('El temps mentre hi camineu', 'El tiempo mientras camina')}>
      <div className="space-y-3">
        <section className="card" aria-labelledby="h-sortida">
          <h3 id="h-sortida" className="card-label">
            {plan.chosen && !isBest ? t('La sortida triada', 'La salida elegida') : t('La millor sortida dels pròxims dies', 'La mejor salida de los próximos días')}
          </h3>
          <p className="mt-1 text-[19px] font-semibold leading-snug text-[var(--ink)]">
            {t(
              `Sortint ${day(w.start)} a ${hourSpoken(w.start)}, arribeu cap a ${clock(w.end, 'ca')}.`,
              `Saliendo ${day(w.start)} a ${hourSpoken(w.start, 'es')}, la llegada es hacia ${clock(w.end, 'es')}.`,
            )}
          </p>
          <p className="mt-1 text-[15px] text-[var(--ink-2)]">
            {rainText(w, lang)}
            {w.firstSnow && w.firstSnow.snowLevel != null && ' '}
            {w.firstSnow && w.firstSnow.snowLevel != null && t(
              `Per sobre d'uns ${int(w.firstSnow.snowLevel)} m, el que cau és neu.`,
              `Por encima de unos ${int(w.firstSnow.snowLevel)} m, lo que cae es nieve.`,
            )}
            {w.dark && w.dark !== w.points[0] && ' '}
            {w.dark && w.dark !== w.points[0] && t(
              `Es fa fosc pel camí, cap a ${clock(w.dark.at, 'ca')}, al km ${kmAt(w.dark)}.`,
              `Oscurece por el camino, hacia ${clock(w.dark.at, 'es')}, en el km ${kmAt(w.dark)}.`,
            )}
            {w.dark === w.points[0] && t(' La sortida és de nit.', ' La salida es de noche.')}
          </p>
          <Warnings plan={plan} lang={lang} />

          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
            {w.coldest && !sameTemp && <Extreme label={t('El punt més fred', 'El punto más frío')} p={w.coldest} lang={lang} />}
            {w.warmest && !sameTemp && <Extreme label={t('El punt més càlid', 'El punto más cálido')} p={w.warmest} lang={lang} />}
            {w.coldest && sameTemp && (
              <Extreme label={t('La mateixa temperatura tot el camí', 'La misma temperatura todo el camino')} p={w.coldest} lang={lang} />
            )}
            {w.gust?.gust != null && (
              <div className="col-span-2 rounded-2xl border border-[var(--line-soft)] px-4 py-3 lg:col-span-1">
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                  {t('La ratxa més forta a la zona', 'La racha más fuerte en la zona')}
                </p>
                <p className="tnum mt-1 text-3xl font-semibold text-[var(--ink)]">{int(msToKmh(w.gust.gust))} <span className="text-lg">km/h</span></p>
                <p className="mt-1 text-[14px] text-[var(--ink-2)]">
                  {t(`Cap a ${clock(w.gust.at, 'ca')}. A les carenes pot bufar molt més fort.`, `Hacia ${clock(w.gust.at, 'es')}. En las crestas puede soplar mucho más fuerte.`)}
                </p>
              </div>
            )}
          </div>

          <div className="mt-5">
            <ElevationProfile
              profile={plan.profile}
              km={route.km}
              lang={lang}
              wet={w.points.map((p) => p.mm >= 0.1)}
              snowLine={snowLine}
              marks={[
                ...(w.coldest && !sameTemp ? [{ m: w.coldest.km * 1000, color: '#7fb8ff', label: temp(w.coldest.t, 0) }] : []),
                ...(w.warmest && !sameTemp ? [{ m: w.warmest.km * 1000, color: '#ffb061', label: temp(w.warmest.t, 0) }] : []),
              ]}
            />
          </div>

          <div className="scroll-x mt-4">
            <table className="data-table max-sm:text-[13px] max-sm:[&_td]:px-1 max-sm:[&_th]:px-1 [&_td.num]:whitespace-nowrap">
              <thead>
                <tr>
                  <th scope="col">{t('Hora', 'Hora')}</th>
                  <th scope="col" className="num">{t('On', 'Dónde')}</th>
                  <th scope="col">{t('Cel', 'Cielo')}</th>
                  <th scope="col" className="num">{t('Allà', 'Allí')}</th>
                  <th scope="col" className="num">{t('Pluja', 'Lluvia')}</th>
                  <th scope="col" className="num">{t('Ratxa', 'Racha')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p, i) => (
                  <tr key={`${p.at}-${i}`}>
                    <td className="whitespace-nowrap font-medium text-[var(--ink)]">{clock(p.at, lang).replace(/^l[ae]s? /, '')}</td>
                    <td className="num">
                      {int(p.alt)} m
                      <span className="block text-xs text-[var(--muted)]">
                        {i === 0 ? t('la sortida', 'la salida') : i === rows.length - 1 ? t("l'arribada", 'la llegada') : `km ${kmAt(p)}`}
                      </span>
                    </td>
                    <td><WeatherIcon code={p.code} lang={lang} size={26} isDay={p.isDay} /></td>
                    <td className="num"><Pill t={p.t} /></td>
                    <td className="num">
                      {p.mm >= 0.1
                        ? <>{num(p.mm, 1)} mm{p.snowLevel != null && p.alt >= p.snowLevel && <span className="block text-xs text-[var(--muted)]">{t('neu', 'nieve')}</span>}</>
                        : (p.prob ?? 0) >= 20 ? <span className="text-[var(--muted)]">{int(p.prob)} %</span> : '—'}
                    </td>
                    <td className="num">{p.gust != null ? `${int(msToKmh(p.gust))} km/h` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form action={action} method="get" className="mt-5 flex flex-wrap items-end gap-3">
            <label className="text-[14px] text-[var(--ink-2)]">
              <span className="mb-1 block">{t('Dia de sortida', 'Día de salida')}</span>
              <select name="dia" defaultValue={w.start.slice(0, 10)} className={SELECT}>
                {planDays().map((d) => <option key={d} value={d}>{capFirst(day(d))}</option>)}
              </select>
            </label>
            <label className="text-[14px] text-[var(--ink-2)]">
              <span className="mb-1 block">{t('Hora', 'Hora')}</span>
              <select name="hora" defaultValue={String(Number(w.start.slice(11, 13)))} className={SELECT}>
                {START_HOURS.map((h) => <option key={h} value={h}>{h} h</option>)}
              </select>
            </label>
            {direction}
            <button type="submit" className={BUTTON}>{t('Mostra', 'Mostrar')}</button>
          </form>
          <p className="source">
            {t(
              `${capFirst(hoursText(w.hours))} caminant, sense comptar les parades. Cada punt porta el temps de l'hora en què s'hi passa, amb la temperatura a la seva altitud; la pluja i el vent són els del lloc més proper amb predicció. Les hores de pas es calculen amb la regla de Naismith i poden variar força.`,
              `${capFirst(hoursText(w.hours))} caminando, sin contar las paradas. Cada punto lleva el tiempo de la hora a la que se pasa, con la temperatura a su altitud; la lluvia y el viento son los del lugar más cercano con predicción. Las horas de paso se calculan con la regla de Naismith y pueden variar bastante.`,
            )}
          </p>
        </section>

        {plan.options.length > 1 && (
          <section className="card" aria-labelledby="h-quan">
            <h3 id="h-quan" className="card-label">{t('Quin dia anar-hi', 'Qué día ir')}</h3>
            <form action={action} method="get">
              {plan.reversed && <input type="hidden" name="sentit" value="invers" />}
              <ul className="rows">
                {plan.options.map(({ day: d, walk: o }) => (
                  <li key={d}>
                    <span className="row-main flex-1">
                      <span className="row-title">
                        {capFirst(day(d))}
                        {plan.best === o.start && <span className="ml-2 text-[13px] font-semibold text-[var(--accent)]">{t('el millor', 'el mejor')}</span>}
                      </span>
                      <span className="row-sub whitespace-normal!">
                        {t(`sortint a ${hourSpoken(o.start)}`, `saliendo a ${hourSpoken(o.start, 'es')}`)}
                        {' · '}
                        {o.storm ? t('tempesta', 'tormenta') : o.firstSnow ? t('neu', 'nieve')
                          : o.firstRain ? `${num(o.mm, 1)} mm`
                            : o.maxProb >= 30 ? t(`${int(o.maxProb)} % de pluja`, `${int(o.maxProb)} % de lluvia`) : t('sense pluja', 'sin lluvia')}
                        {o.gust?.gust != null && ` · ${int(msToKmh(o.gust.gust))} km/h`}
                        {o.dark && ` · ${t('acabant de nit', 'acabando de noche')}`}
                      </span>
                    </span>
                    <span className="row-value flex flex-col gap-1 sm:flex-row"><Pill t={o.coldest?.t ?? null} /> <Pill t={o.warmest?.t ?? null} /></span>
                    <button
                      type="submit" name="sortida" value={o.start.slice(0, 13)}
                      className="ml-3 rounded-xl border border-[var(--line)] px-3 py-1.5 text-[14px] text-[var(--ink)]"
                    >
                      {t('Mostra', 'Mostrar')}<span className="sr-only"> {day(d)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </form>
            <p className="source">
              {t(
                "La millor hora de cada dia és la que té menys pluja, vent, fred o calor, i acaba amb claror. Si hi ha un avís oficial taronja o vermell, es deixa per al final.",
                'La mejor hora de cada día es la que tiene menos lluvia, viento, frío o calor, y acaba con luz. Si hay un aviso oficial naranja o rojo, se deja para el final.',
              )}
            </p>
          </section>
        )}
      </div>
    </Section>
  );
}
