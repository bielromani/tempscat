import type { Cim, Silueta } from '@/lib/cims';
import { snowLevelFrom } from '@/lib/forecast-merge';
import { int, temp } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { liftTemp } from '@/lib/lift-temp';
import type { Location } from '@/lib/territory';
import { currentFor, forecastFor, localNowHour } from '@/lib/weather';

const DIR: Record<string, [string, string]> = {
  S: ['sud', 'sur'], SO: ['sud-oest', 'suroeste'], O: ['oest', 'oeste'], NO: ['nord-oest', 'noroeste'],
  N: ['nord', 'norte'], NE: ['nord-est', 'noreste'], E: ['est', 'este'], SE: ['sud-est', 'sureste'],
};

/**
 * La muntanya amb el temps dibuixat a sobre: la temperatura a cada alçada, on
 * és la isozero i, si n'ha de caure, la cota de neu.
 *
 * Les xifres surten del mateix càlcul que `AltitudeWeather`: el dibuix i la
 * targeta d'«ara» no poden dir dues temperatures del mateix cim.
 */
export async function CimPanorama({ cim, s, base, lang }: {
  cim: Cim;
  s: Silueta;
  base: Location;
  lang: Lang;
}) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const [current, forecast] = await Promise.all([currentFor(base), forecastFor(base)]);
  const nowHour = localNowHour();
  const i0 = forecast?.hourly.findIndex((h) => h.time.slice(0, 13) === nowHour) ?? -1;
  const freezing = i0 >= 0 ? forecast!.hourly[i0].freezingLevel ?? null : null;
  const valley = current && current.ageMin <= 90 ? current.temperatureAdjusted ?? current.temperature : null;
  const at = (m: number) => liftTemp(valley, base.altitud, m, freezing);

  const wet = i0 >= 0 ? forecast!.hourly.slice(i0, i0 + 24).filter((h) => (h.precipitation ?? 0) >= 0.1) : [];
  const snow = wet.length ? snowLevelFrom(wet) : null;

  const W = 1000;
  const H = 440;
  const L = 180;
  const lo = Math.min(...s.near);
  const hi = Math.max(cim.alt, ...s.near);
  const span = Math.max(500, hi - lo);
  const y0 = lo - span * 0.06;
  const y1 = lo + span * 1.28;
  const Y = (m: number) => H - ((m - y0) / (y1 - y0)) * H;
  const path = (xs: number[]) => `M0 ${H}${xs.map((m, i) => `L${((i / (xs.length - 1)) * W).toFixed(0)} ${Y(m).toFixed(0)}`).join('')}L${W} ${H}Z`;
  const near = path(s.near);

  // Les alçades rodones que hi caben, i prou separades per poder-les llegir.
  const step = [100, 200, 250, 500, 1000].find((k) => span / k <= 4.2) ?? 1000;
  const marks: number[] = [];
  for (let m = Math.ceil((lo + span * 0.1) / step) * step; m <= cim.alt - step * 0.35; m += step) marks.push(m);

  const summit = at(cim.alt);
  const inView = (m: number | null): m is number => m != null && m > y0 + span * 0.04 && m < y1 - span * 0.04;
  // Dues ratlles gairebé a la mateixa alçada: es queda la de la neu i l'altra es diu al peu.
  const showZero = inView(freezing) && !(inView(snow) && Math.abs(Y(freezing) - Y(snow)) < 46);
  const [ca, es] = DIR[s.from] ?? ['sud', 'sur'];

  return (
    <section className="card peak-panorama mt-6" aria-labelledby="h-panorama">
      <h2 id="h-panorama" className="card-label">{t('La muntanya, ara mateix', 'La montaña, ahora mismo')}</h2>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t(
          `Silueta del cim, amb la temperatura a cada alçada. A dalt, ${summit != null ? temp(summit, 0) : 'sense dada'}.`,
          `Silueta de la cima, con la temperatura a cada altura. Arriba, ${summit != null ? temp(summit, 0) : 'sin dato'}.`,
        )}
        className="block h-auto w-full rounded-2xl [&_text]:text-[34px] sm:[&_text]:text-[21px] [&_text.peak-t]:text-[60px] sm:[&_text.peak-t]:text-[44px]"
      >
        <defs>
          <linearGradient id="pk-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="oklch(38% 0.1 255)" />
            <stop offset="1" stopColor="oklch(66% 0.09 235)" />
          </linearGradient>
          <linearGradient id="pk-near" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="oklch(44% 0.05 235)" />
            <stop offset="1" stopColor="oklch(27% 0.05 245)" />
          </linearGradient>
          {freezing != null && (
            <clipPath id="pk-cold"><rect x="0" y="0" width={W} height={Math.max(0, Math.min(H, Y(freezing)))} /></clipPath>
          )}
        </defs>
        <rect width={W} height={H} fill="url(#pk-sky)" />
        <path d={path(s.far)} fill="oklch(52% 0.06 245)" />
        <path d={near} fill="url(#pk-near)" />
        {/* El que és sota zero, en blau gel. No és neu: és l'aire. */}
        {freezing != null && <path d={near} fill="oklch(78% 0.07 225)" fillOpacity="0.5" clipPath="url(#pk-cold)" />}

        {marks.map((m) => {
          const v = at(m);
          return (
            <g key={m}>
              <line x1={0} x2={W} y1={Y(m)} y2={Y(m)} stroke="#fff" strokeOpacity="0.22" />
              <text x={16} y={Y(m) - 8} fill="#fff" stroke="#14294a" strokeWidth={5} strokeOpacity={0.6} paintOrder="stroke">
                {v != null ? `${int(m)} m · ${temp(v, 0)}` : `${int(m)} m`}
              </text>
            </g>
          );
        })}

        {showZero && (
          <g>
            <line x1={freezing > cim.alt ? W * 0.64 : L} x2={W} y1={Y(freezing)} y2={Y(freezing)} stroke="oklch(88% 0.1 220)" strokeWidth="2.5" strokeDasharray="12 8" />
            <text x={W - 16} y={Y(freezing) - 9} textAnchor="end" fill="#fff" stroke="#14294a" strokeWidth={5} strokeOpacity={0.6} paintOrder="stroke">
              {t(`0 °C a ${int(freezing)} m`, `0 °C a ${int(freezing)} m`)}
            </text>
          </g>
        )}
        {inView(snow) && (
          <g>
            <line x1={snow > cim.alt ? W * 0.64 : L} x2={W} y1={Y(snow)} y2={Y(snow)} stroke="#fff" strokeWidth="3" />
            <text x={W - 16} y={Y(snow) - 9} textAnchor="end" fill="#fff" stroke="#14294a" strokeWidth={5} strokeOpacity={0.6} paintOrder="stroke">
              {t(`Neu des de ${int(snow)} m`, `Nieve desde ${int(snow)} m`)}
            </text>
          </g>
        )}

        <circle cx={W / 2} cy={Y(cim.alt)} r="8" fill="#fff" stroke="#14294a" strokeWidth="3" />
        {summit != null && (
          <text className="peak-t" x={W / 2} y={Y(cim.alt) - 20} textAnchor="middle" fontWeight={650} fill="#fff" stroke="#14294a" strokeWidth={6} strokeOpacity={0.6} paintOrder="stroke">
            {temp(summit, 0)}
          </text>
        )}
      </svg>
      <p className="source">
        {t(
          `La silueta real, vista des ${/^[aeiou]/.test(ca) ? "de l'" : 'del '}${ca} i estirada cap amunt: vuit quilòmetres d'ample, del model d'elevació de Copernicus. La temperatura a cada alçada és una correcció d'altura.`,
          `La silueta real, vista desde el ${es} y estirada hacia arriba: ocho kilómetros de ancho, del modelo de elevación de Copernicus. La temperatura a cada altura es una corrección de altura.`,
        )}
        {freezing != null && (freezing < hi
          ? t(` En blau clar, el que ara és sota zero: la isozero és a ${int(freezing)} m.`, ` En azul claro, lo que ahora está bajo cero: la isocero está a ${int(freezing)} m.`)
          : t(` La isozero és més amunt, a ${int(freezing)} m.`, ` La isocero está más arriba, a ${int(freezing)} m.`))}
        {snow != null && ` ${t('La cota de neu és la de les pròximes 24 hores:', 'La cota de nieve es la de las próximas 24 horas:')} ${int(snow)} m.`}
      </p>
    </section>
  );
}
