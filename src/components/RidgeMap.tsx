import Link from '@/components/Link';
import { capFirst, int, num, stationShort } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { mountainShapes } from '@/lib/mountain-shapes';
import { temperatureColor, temperatureInk } from '@/lib/scales';
import type { MountainStation } from '@/lib/activities';

const W = 1000;
const H = 430;
const LO = 500;
const HI = 3450;

/**
 * El Pirineu de perfil, d'oest a est, amb cada estació a la seva alçada.
 *
 * Un mapa pla diu on és cada estació i amaga el que decideix el temps a dalt,
 * que és la cota. Aquí l'eix horitzontal és la longitud i el vertical, l'altitud
 * de veritat. L'etiqueta s'aparta si en trepitja una altra; el punt no es mou.
 */
export function RidgeMap({ stations, freezing, lang }: { stations: MountainStation[]; freezing: number | null; lang: Lang }) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const { lon: [lon0, lon1], far, near } = mountainShapes().skyline;
  const X = (lon: number) => ((lon - lon0) / (lon1 - lon0)) * W;
  const Y = (m: number) => H - ((m - LO) / (HI - LO)) * H;
  const path = (xs: number[]) => `M0 ${H}${xs.map((m, i) => `L${Math.round((i / (xs.length - 1)) * W)} ${Math.round(Y(m))}`).join('')}L${W} ${H}Z`;

  const placed: Array<[number, number]> = [];
  const pins = stations
    .filter((s) => s.temperature != null && s.lon > lon0 && s.lon < lon1)
    .sort((a, b) => b.altitud - a.altitud)
    .map((s) => {
      const [x, y] = [X(s.lon), Y(s.altitud)];
      const spots = [[0, -38], [0, 38], [-34, -62], [34, -62], [0, -92], [-44, 52], [44, 52], [0, 92], [-60, -110], [60, -110], [0, -146], [0, 146]];
      const free = ([dx, dy]: number[]) => y + dy > 24 && y + dy < H - 24 && x + dx > 32 && x + dx < W - 32
        && placed.every(([qx, qy]) => Math.abs(x + dx - qx) > 62 || Math.abs(y + dy - qy) > 50);
      const [dx, dy] = spots.find(free) ?? spots[0];
      placed.push([x + dx, y + dy]);
      return { s, x, y, lx: x + dx, ly: y + dy };
    });
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(2)}%`;

  return (
    <div className="scroll-x">
      <div className="ridge">
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          {freezing != null && <clipPath id="rg-cold"><rect width={W} height={Math.max(0, Math.min(H, Y(freezing)))} /></clipPath>}
          <path className="far" d={path(far)} />
          {freezing != null && <path className="cold" d={path(far)} clipPath="url(#rg-cold)" />}
          <path className="near" d={path(near)} />
          {[1000, 2000, 3000].map((m) => (
            <g key={m} className="mark">
              <path d={`M0 ${Y(m)}H${W}`} />
              <text x="8" y={Y(m) - 6}>{`${int(m)} m`}</text>
            </g>
          ))}
          {freezing != null && freezing < HI - 100 && (
            <g className="zero">
              <path d={`M0 ${Y(freezing)}H${W}`} />
              <text x={W - 8} y={Y(freezing) - 7} textAnchor="end">{`0 °C · ${int(freezing)} m`}</text>
            </g>
          )}
          {pins.map(({ s, x, y, lx, ly }) => (
            <g key={s.codi} className="pin">
              <path d={`M${Math.round(x)} ${Math.round(y)}L${Math.round(lx)} ${Math.round(ly)}`} />
              <circle cx={Math.round(x)} cy={Math.round(y)} r="5" />
            </g>
          ))}
        </svg>
        {pins.map(({ s, lx, ly }) => (
          <Link
            key={s.codi}
            href={`/estacions/${s.codi}`}
            style={{ left: pct(lx, W), top: pct(ly, H), background: temperatureColor(s.temperature as number), color: temperatureInk(s.temperature as number) }}
          >
            <b className="tnum">{num(s.temperature, 0)}°</b>
            {s.gustKmh != null && <small className="tnum">{s.gustKmh} km/h</small>}
            <span>{capFirst(stationShort(s.nom))} · {int(s.altitud)} m</span>
          </Link>
        ))}
        <span className="end w">{t('oest', 'oeste')}</span>
        <span className="end e">{t('est', 'este')}</span>
      </div>
    </div>
  );
}
