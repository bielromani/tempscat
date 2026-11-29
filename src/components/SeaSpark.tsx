import type { SeaStretch } from '@/lib/activities';
import { dayTiny, num } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';

/**
 * L'onada dels pròxims tres dies, dibuixada com un tros de mar.
 *
 * `top` és el mateix per a tots els trams: amb una escala per targeta, un mar
 * de mig metre i un de dos es veurien iguals.
 */
export function SeaSpark({ s, top, lang }: { s: SeaStretch; top: number; lang: Lang }) {
  const pts = s.hours.filter((h): h is { time: string; wave: number } => h.wave != null);
  if (pts.length < 4) return null;
  const W = 300;
  const H = 84;
  const base = H - 4;
  const x = (i: number) => Math.round((i / (pts.length - 1)) * W);
  const y = (m: number) => Math.round((base - (m / (top * 1.1)) * (base - 34)) * 10) / 10;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.wave)}`).join('');

  const days: Array<{ date: string; from: number; to: number; max: number }> = [];
  pts.forEach((p, i) => {
    const date = p.time.slice(0, 10);
    const last = days.at(-1);
    if (last?.date === date) { last.to = i; last.max = Math.max(last.max, p.wave); } else days.push({ date, from: i, to: i, max: p.wave });
  });

  return (
    <div className="sea-spark">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={tr(lang, "L'onada dels pròxims dies", 'La ola de los próximos días')}
      >
        <path className="sea" d={`${line}L${W} ${H}L0 ${H}Z`} />
        <path className="crest" d={line} />
        {days.map((d, k) => {
          const x0 = x(d.from);
          const wide = x(Math.min(d.to + 1, pts.length - 1)) - x0;
          return (
            <g key={d.date}>
              {k > 0 && <path className="day" d={`M${x0} 0V${H}`} />}
              {wide > 46 && <text className="d" x={x0 + 6} y="13">{k === 0 ? tr(lang, 'avui', 'hoy') : dayTiny(`${d.date}T12:00`, lang)}</text>}
              {wide > 46 && <text className="m" x={x0 + 6} y="28">{`${num(d.max, 1)} m`}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
