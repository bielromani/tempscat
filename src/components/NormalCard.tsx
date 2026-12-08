import type { NotableDay } from '@/lib/climate-math';
import { DAY_SPREAD_HALF } from '@/lib/climate-math';
import { dateShort, deName, int, num } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { temperatureColor } from '@/lib/scales';

const DAY_MS = 86_400_000;

/** «del 26 de novembre», però «de l'1 de desembre». */
function fromTo(day: string, lang: Lang): string {
  const shift = (k: number) => new Date(Date.parse(`${day}T12:00:00Z`) + k * DAY_MS).toISOString().slice(0, 10);
  const a = shift(-DAY_SPREAD_HALF);
  const b = shift(DAY_SPREAD_HALF);
  if (lang === 'es') return `del ${dateShort(a, lang)} al ${dateShort(b, lang)}`;
  const vowel = (d: string) => ['01', '11'].includes(d.slice(8, 10));
  return `${vowel(a) ? "de l'" : 'del '}${dateShort(a)} ${vowel(b) ? "a l'" : 'al '}${dateShort(b)}`;
}

/**
 * Una lectura d'avui o d'ahir, posada entre les dels mateixos dies de tots els
 * anys de la seva estació.
 *
 * Només surt quan és estranya —per sota del 20 % o per damunt del 80 %—, i el
 * dibuix ho ensenya: la franja clara és on cauen sis de cada deu d'aquests
 * dies, i el punt és avui.
 */
export function NormalCard({ n, stationName, lang }: { n: NotableDay; stationName: string; lang: Lang }) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const { cuts, spread, place, value } = n;
  const isMax = n.which === 'max';
  const high = place.side === 'high';

  const lead = isMax
    ? n.isToday
      ? t(`La màxima d'avui ja és de ${num(value, 1)} °C`, `La máxima de hoy ya es de ${num(value, 1)} °C`)
      : t(`La màxima d'ahir va ser de ${num(value, 1)} °C`, `La máxima de ayer fue de ${num(value, 1)} °C`)
    : n.isToday
      ? t(`La mínima d'avui ha baixat a ${num(value, 1)} °C`, `La mínima de hoy ha bajado a ${num(value, 1)} °C`)
      : t(`La mínima d'ahir va ser de ${num(value, 1)} °C`, `La mínima de ayer fue de ${num(value, 1)} °C`);
  const what = isMax ? t('màximes', 'máximas') : t('mínimes', 'mínimas');
  const adj = high ? t('alta', 'alta') : t('baixa', 'baja');
  const tail = place.pct === 100
    ? t(`, la més ${adj} de totes les ${what} d'aquestes dates des de ${spread.since}`,
      `, la más ${adj} de todas las ${what} de estas fechas desde ${spread.since}`)
    : t(`, més ${adj} que el ${place.pct} % de les ${what} d'aquestes dates des de ${spread.since}`,
      `, más ${adj} que el ${place.pct} % de las ${what} de estas fechas desde ${spread.since}`);

  // L'eix: del més baix al més alt de la sèrie, i el valor d'avui si en surt.
  const W = 320;
  const lo = Math.min(cuts[0], value) - 0.5;
  const hi = Math.max(cuts[7], value) + 0.5;
  const x = (v: number) => Math.round(((v - lo) / (hi - lo)) * W * 10) / 10;
  const count = isMax ? spread.nMax : spread.nMin;

  return (
    <section className="card normal-card" aria-labelledby="h-normal">
      <h2 id="h-normal" className="card-label">
        {/* eslint-disable-next-line @next/next/no-img-element -- icona SVG de 2 kB */}
        <img src={'/icons/w/thermometer.svg'} width={22} height={22} alt="" />
        {t('Comparat amb el normal', 'Comparado con lo normal')}
      </h2>
      <p className="normal-lead">{lead}{tail}.</p>
      <svg viewBox={`0 0 ${W} 58`} role="img" aria-label={t(
        `Entre ${num(cuts[3], 1)} i ${num(cuts[4], 1)} °C, sis de cada deu d'aquests dies`,
        `Entre ${num(cuts[3], 1)} y ${num(cuts[4], 1)} °C, seis de cada diez de estos días`,
      )}>
        <rect className="all" x={x(cuts[0])} y="22" width={x(cuts[7]) - x(cuts[0])} height="10" rx="5" />
        <rect className="mid" x={x(cuts[2])} y="22" width={x(cuts[5]) - x(cuts[2])} height="10" />
        <rect className="core" x={x(cuts[3])} y="22" width={x(cuts[4]) - x(cuts[3])} height="10" />
        <text className="tag" x={(x(cuts[3]) + x(cuts[4])) / 2} y="14" textAnchor="middle">{t('el normal', 'lo normal')}</text>
        <text x={x(cuts[0])} y="50" textAnchor="start">{`${num(cuts[0], 1)}°`}</text>
        <text x={x(cuts[7])} y="50" textAnchor="end">{`${num(cuts[7], 1)}°`}</text>
        <circle cx={x(value)} cy="27" r="8" style={{ fill: temperatureColor(value) }} />
      </svg>
      <p className="source">
        {t(
          `${isMax ? 'Màxima' : 'Mínima'} mesurada a l'estació ${deName(stationName)}, comparada amb les ${int(count)} ${what} ${fromTo(n.day, lang)} de ${spread.years} anys. La franja clara és on cauen sis de cada deu.`,
          `${isMax ? 'Máxima' : 'Mínima'} medida en la estación ${deName(stationName, 'es')}, comparada con las ${int(count)} ${what} ${fromTo(n.day, lang)} de ${spread.years} años. La franja clara es donde caen seis de cada diez.`,
        )}
      </p>
    </section>
  );
}
