import { WeatherIcon } from './WeatherIcon';
import { temperatureColor, temperatureInk, precipitationColor } from '@/lib/scales';
import { msToKmh, windCardinal } from '@/lib/variables';
import { codeLabel, isWet, weatherCode } from '@/lib/weather-codes';
import { tr, type Lang } from '@/lib/lang';
import { dateLong, dateShort, hour as hourLabel, num, relativeDay } from '@/lib/format';
import type { HourlyPoint } from '@/lib/weather';
import { rainWarnedAt, unratedRainLabel, warnedIconLabel, type RainWarning } from '@/lib/narrative';

/**
 * Tabla horaria detallada.
 *
 * Es una `<table>` semántica de verdad, no una rejilla de divs, por tres
 * razones: un lector de pantalla la puede recorrer por filas y columnas, el
 * crawler la entiende como datos estructurados —y puede acabar en un fragmento
 * destacado—, y el usuario puede copiarla y pegarla en una hoja de cálculo.
 *
 * Va plegada por defecto: el 90 % del tráfico mira si lloverá y se va, y no
 * debe pagar el desplazamiento de 48 filas para llegar al resto de la página.
 */

interface Props {
  hourly: HourlyPoint[];
  hours?: number;
  /** Dia d'avui en hora local, per poder escriure "avui" i "dema". */
  today?: string;
  /**
   * Els avisos de pluja i tempesta del lloc. A les hores que cobreixen, el nom
   * del temps no porta la intensitat del model: «Pluja», no «Pluja feble». La
   * mateixa regla que el titular; ver `unratedRainLabel()`.
   */
  rainWarnings?: RainWarning[];
  lang?: Lang;
}

/**
 * El detall hora a hora.
 *
 * ## Per què ja no és un desplegable
 *
 * Ho era, i tenia sentit mentre estava enmig de la pàgina: quaranta-vuit files
 * obertes de bon començament són una paret. Ara viu darrere d'una pestanya
 * —«Hora per hora», al costat del gràfic— i la pestanya ja fa aquella feina.
 * Deixar-hi el `<details>` volia dir dos clics per veure una taula que ja
 * s'havia demanat, i un títol repetit a dins.
 */
export function HourlyTable({ hourly, hours = 48, today, rainWarnings = [], lang = 'ca' }: Props) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const data = hourly.slice(0, hours);
  if (!data.length) return null;

  // Agrupar por día para intercalar cabeceras legibles.
  const days = new Map<string, HourlyPoint[]>();
  for (const h of data) {
    const d = h.time.slice(0, 10);
    const arr = days.get(d) ?? [];
    arr.push(h);
    days.set(d, arr);
  }

  const hasUv = data.some((h) => h.uvIndex != null);
  const hasSnow = data.some((h) => (h.snowfall ?? 0) > 0);

  return (
    <div className="overflow-hidden rounded-lg border border-[var(--line-soft)] bg-[var(--surface)]">
      <div className="scroll-x">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">
            {t('Predicció hora a hora: temperatura, precipitació, vent i cel',
              'Predicción hora a hora: temperatura, precipitación, viento y cielo')}
          </caption>
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-[var(--muted)]">
              <th scope="col" className="sticky left-0 z-10 bg-[var(--surface-2)] px-3 py-2 font-semibold">Hora</th>
              <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">{t('Cel', 'Cielo')}</th>
              <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">Temp. <span className="font-normal normal-case">°C</span></th>
              <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">{t('Sensació', 'Sensación')} <span className="font-normal normal-case">°C</span></th>
              <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">{t('Pluja', 'Lluvia')} <span className="font-normal normal-case">mm</span></th>
              <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">Prob. <span className="font-normal normal-case">%</span></th>
              <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">{t('Vent', 'Viento')} <span className="font-normal normal-case">km/h</span></th>
              <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">{t('Ratxa', 'Racha')} <span className="font-normal normal-case">km/h</span></th>
              <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">{t('Humitat', 'Humedad')} <span className="font-normal normal-case">%</span></th>
              {hasUv && <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">UV</th>}
              {hasSnow && <th scope="col" className="bg-[var(--surface-2)] px-2 py-2 font-semibold">{t('Neu', 'Nieve')} <span className="font-normal normal-case">cm</span></th>}
            </tr>
          </thead>

          {[...days].map(([day, hs]) => (
            <tbody key={day}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={hasUv && hasSnow ? 11 : hasUv || hasSnow ? 10 : 9}
                  className="border-y border-[var(--line-soft)] bg-[var(--surface-2)] px-3 py-1.5 text-left text-xs font-semibold text-[var(--ink-2)]"
                >
                  {today
                    ? `${relativeDay(hs[0].time, today, lang)}, ${dateShort(hs[0].time, lang)}`
                    : dateLong(hs[0].time, lang)}
                </th>
              </tr>
              {hs.map((h) => {
                const w = weatherCode(h.weatherCode);
                const warned = rainWarnedAt(rainWarnings, h.time);
                return (
                  <tr key={h.time} className="border-b border-[var(--line-soft)] last:border-0">
                    <th scope="row" className="tnum sticky left-0 z-10 bg-[var(--surface)] px-3 py-1.5 text-left font-medium text-[var(--ink-2)]">
                      {hourLabel(h.time)}
                    </th>
                    <td className="px-2 py-1.5">
                      <span className="flex items-center gap-1.5">
                        <WeatherIcon code={h.weatherCode} isDay={h.isDay} size={22} label={warnedIconLabel(h.weatherCode, warned, lang)} lang={lang} />
                        <span className="hidden text-xs text-[var(--muted)] sm:inline">
                          {(warned && unratedRainLabel(h.weatherCode, lang)) || codeLabel(w, lang)}
                        </span>
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      {h.temperature != null && (
                        <span
                          className="tnum inline-block rounded px-1.5 py-0.5 text-xs font-semibold"
                          style={{ background: temperatureColor(h.temperature), color: temperatureInk(h.temperature) }}
                        >
                          {h.temperature.toFixed(0)}°
                        </span>
                      )}
                    </td>
                    <td className="tnum px-2 py-1.5 text-[var(--muted)]">
                      {h.apparent != null ? `${h.apparent.toFixed(0)}°` : '—'}
                    </td>
                    <td className="tnum px-2 py-1.5">
                      {h.precipitation && h.precipitation >= 0.05 ? (
                        <span
                          className="inline-block rounded px-1.5 py-0.5 text-xs font-medium"
                          style={{ background: precipitationColor(h.precipitation), color: 'oklch(20% 0.02 245)' }}
                        >
                          {num(h.precipitation, 1)}
                        </span>
                      ) : h.precipitation || (h.precipitation === 0 && isWet(h.weatherCode)) ? (
                        /* «Plugim» amb un guió als mil·límetres es llegia com una
                           contradicció: en cau, però menys del que s'escriu. */
                        <span className="text-xs text-[var(--muted)]">&lt;{num(0.1, 1)}</span>
                      ) : <span className="text-[var(--line)]">—</span>}
                    </td>
                    <td className="tnum px-2 py-1.5 text-[var(--ink-2)]">
                      {h.precipProbability != null && h.precipProbability > 0 ? h.precipProbability : '—'}
                    </td>
                    <td className="tnum px-2 py-1.5 text-[var(--ink-2)]">
                      {h.windSpeed != null ? `${msToKmh(h.windSpeed).toFixed(0)}` : '—'}
                      {h.windDirection != null && <span className="ml-1 text-xs text-[var(--muted)]">{windCardinal(h.windDirection)}</span>}
                    </td>
                    <td className="tnum px-2 py-1.5 text-[var(--ink-2)]">
                      {h.windGust != null ? (
                        <span style={msToKmh(h.windGust) >= 60 ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>
                          {msToKmh(h.windGust).toFixed(0)}
                        </span>
                      ) : '—'}
                    </td>
                    <td className="tnum px-2 py-1.5 text-[var(--muted)]">
                      {h.humidity ?? '—'}
                    </td>
                    {hasUv && (
                      <td className="tnum px-2 py-1.5">
                        {h.uvIndex != null && h.uvIndex > 0 ? (
                          <span style={h.uvIndex >= 8 ? { color: 'var(--bad)', fontWeight: 600 } : h.uvIndex >= 6 ? { color: 'var(--warn)', fontWeight: 600 } : undefined}>
                            {h.uvIndex}
                          </span>
                        ) : <span className="text-[var(--line)]">—</span>}
                      </td>
                    )}
                    {hasSnow && (
                      <td className="tnum px-2 py-1.5 text-[var(--ink-2)]">
                        {h.snowfall ? num(h.snowfall, 1) : <span className="text-[var(--line)]">—</span>}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>

      <p className="border-t border-[var(--line-soft)] px-4 py-2 text-xs leading-relaxed text-[var(--muted)]">
        {t(
          'Les unitats van als encapçalaments. La probabilitat és la que dona el model, no el percentatge de models que preveuen pluja: són dues coses diferents.',
          'Las unidades van en los encabezados. La probabilidad es la que da el modelo, no el porcentaje de modelos que prevén lluvia: son dos cosas distintas.',
        )}
      </p>
    </div>
  );
}
