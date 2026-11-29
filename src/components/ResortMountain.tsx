import { dayTiny, int, num } from '@/lib/format';
import { snowLevelFrom } from '@/lib/forecast-merge';
import type { HourlyPoint } from '@/lib/forecast-types';
import { tr, type Lang } from '@/lib/lang';
import { shareAboveSnowLine, type ResortNow, type StationNow } from '@/lib/mountain';
import { mountainShapes } from '@/lib/mountain-shapes';
import { temperatureColor, temperatureInk } from '@/lib/scales';

/** Els colors de les pistes, de més fàcil a més difícil. */
const PISTES: Array<[string, string, [string, string]]> = [
  ['Verda', 'oklch(68% 0.16 150)', ['verdes', 'verdes']],
  ['Blava', 'oklch(64% 0.15 245)', ['blaves', 'azules']],
  ['Vermella', 'oklch(60% 0.2 25)', ['vermelles', 'rojas']],
  ['Negra', 'oklch(14% 0.01 250)', ['negres', 'negras']],
];

/** Menys d'això en un dia no és una nevada ni una ploguda. */
const WET_MM = 0.5;

/**
 * Una estació d'esquí dibuixada: la muntanya de veritat, de quina cota a quina
 * van les pistes, la temperatura mesurada a cada alçada i on és el zero.
 *
 * A sota, els quatre dies que vénen: la part de les pistes on el que caigui
 * serà neu. Surt de la isozero del model, com la cota de neu de les fitxes, i
 * només els dies que hi ha precipitació.
 */
export function ResortMountain({ resort, stations, hourly, nowHour, lang }: {
  resort: ResortNow;
  stations: StationNow[];
  hourly: HourlyPoint[];
  nowHour: string;
  lang: Lang;
}) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const s = mountainShapes().resorts[resort.slug];
  const sl = resort.slopes;
  if (!s) return null;
  // Vallter i Núria no donen la cota de les pistes al catàleg: s'hi dibuixa la muntanya i prou.
  const range = sl?.minM != null && sl.maxM != null ? { minM: sl.minM, maxM: sl.maxM } : null;

  const W = 360;
  const H = 190;
  const lo = Math.min(range?.minM ?? Infinity, ...s.near) - 60;
  const hi = Math.max(range?.maxM ?? 0, s.alt + 120, ...s.near, ...s.far) + 100;
  const y = (m: number) => Math.round((H - ((m - lo) / (hi - lo)) * H) * 10) / 10;
  const path = (xs: number[]) => `M0 ${H}${xs.map((m, i) => `L${Math.round((i / (xs.length - 1)) * W)} ${y(m)}`).join('')}L${W} ${H}Z`;
  const id = `rm-${resort.slug}`;

  const i0 = hourly.findIndex((h) => h.time.slice(0, 13) === nowHour);
  const freezing = i0 >= 0 ? hourly[i0].freezingLevel : null;
  const inView = freezing != null && freezing > lo + 40 && freezing < hi - 60;
  const temps = stations.filter((x) => x.current && x.temperature != null && x.altitudM != null);

  const byDay = new Map<string, HourlyPoint[]>();
  for (const h of i0 >= 0 ? hourly.slice(i0) : []) {
    const list = byDay.get(h.time.slice(0, 10)) ?? [];
    list.push(h);
    byDay.set(h.time.slice(0, 10), list);
  }
  const days = [...byDay].slice(0, 4).map(([date, hs]) => {
    const mm = hs.reduce((a, h) => a + (h.precipitation ?? 0), 0);
    const level = mm >= WET_MM ? snowLevelFrom(hs.filter((h) => (h.precipitation ?? 0) >= 0.1)) : null;
    return { date, mm, level, share: shareAboveSnowLine(level, range) };
  });
  const what = (share: number | null, level: number | null) => {
    if (level == null) return t('sec', 'seco');
    if (share == null) return t('cota de neu', 'cota de nieve');
    if (share === 0) return t('pluja', 'lluvia');
    return share === 100 ? t('neu', 'nieve') : t('neu a dalt', 'nieve arriba');
  };
  const runs = PISTES
    .map(([c, color, names]) => ({ color, names, n: sl?.byColour.find((b) => b.colour === c)?.count ?? 0 }))
    .filter((r) => r.n > 0);

  return (
    <div className="resort-draw">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={range
        ? t(`Les pistes van de ${int(range.minM)} a ${int(range.maxM)} metres`, `Las pistas van de ${int(range.minM)} a ${int(range.maxM)} metros`)
        : t('La silueta de la muntanya', 'La silueta de la montaña')}>
        {range && <clipPath id={`${id}-s`}><rect x="0" y={y(range.maxM)} width={W} height={y(range.minM) - y(range.maxM)} /></clipPath>}
        {freezing != null && <clipPath id={`${id}-z`}><rect x="0" y="0" width={W} height={Math.max(0, Math.min(H, y(freezing)))} /></clipPath>}
        <path className="far" d={path(s.far)} />
        <path className="near" d={path(s.near)} />
        {range && <path className="runs" d={path(s.near)} clipPath={`url(#${id}-s)`} />}
        {freezing != null && <path className="cold" d={path(s.near)} clipPath={`url(#${id}-z)`} />}
        {inView && (
          <g className="zero">
            <path d={`M0 ${y(freezing)}H${W}`} />
            <text x="8" y={y(freezing) - 5}>{`0 °C · ${int(freezing)} m`}</text>
          </g>
        )}
        {range && <g className="range">
          <path d={`M${W - 14} ${y(range.maxM)}V${y(range.minM)}M${W - 20} ${y(range.maxM)}H${W - 8}M${W - 20} ${y(range.minM)}H${W - 8}`} />
          <text x={W - 24} y={y(range.maxM) + 4} textAnchor="end">{`${int(range.maxM)} m`}</text>
          <text x={W - 24} y={Math.min(H - 5, y(range.minM) + 4)} textAnchor="end">{`${int(range.minM)} m`}</text>
        </g>}
        {freezing != null && freezing >= hi - 60 && <text x="8" y="18">{`↑ 0 °C · ${int(freezing)} m`}</text>}
        {temps.map((x) => {
          const yy = Math.max(14, Math.min(H - 14, y(x.altitudM as number)));
          return (
            <g key={x.id}>
              <rect x={W / 2 - 26} y={yy - 12} width="52" height="24" rx="12" style={{ fill: temperatureColor(x.temperature as number) }} />
              <text className="temp" x={W / 2} y={yy + 5} textAnchor="middle" style={{ fill: temperatureInk(x.temperature as number) }}>{`${num(x.temperature, 1)}°`}</text>
            </g>
          );
        })}
      </svg>

      {runs.length > 0 && (
        <div className="resort-runs">
          <div aria-hidden="true">{runs.map((r) => <i key={r.color} style={{ flexGrow: r.n, background: r.color }} />)}</div>
          <p>{runs.map((r) => `${r.n} ${t(...r.names)}`).join(' · ')}</p>
        </div>
      )}

      {days.length > 1 && days.every((d) => d.level == null) && (
        <p className="resort-dry">{t(`Sense precipitació fins ${dayTiny(`${days.at(-1)!.date}T12:00`, lang)}`, `Sin precipitación hasta el ${dayTiny(`${days.at(-1)!.date}T12:00`, lang)}`)}</p>
      )}
      {days.some((d) => d.level != null) && (
        <ol className="resort-days">
          {days.map((d, i) => (
            <li key={d.date}>
              <span className="bar" aria-hidden="true">
                {d.share != null && <i className="snow" style={{ height: `${d.share}%` }} />}
                {d.share != null && <i className="rain" style={{ height: `${100 - d.share}%` }} />}
              </span>
              <span>
                <small>{i === 0 ? t('avui', 'hoy') : dayTiny(`${d.date}T12:00`, lang)}</small>
                <b>{what(d.share, d.level)}</b>
                {d.level != null && <small className="tnum">{num(d.mm, 0)} mm · {int(d.level)} m</small>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
