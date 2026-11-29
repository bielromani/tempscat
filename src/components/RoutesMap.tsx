import Link from '@/components/Link';
import { netClass } from '@/components/RouteCards';
import { num } from '@/lib/format';
import { mapOutline } from '@/lib/map';
import { projectToMap } from '@/lib/mercator';
import type { Route } from '@/lib/routes';
import { miniOf } from '@/lib/routes-mini';

/**
 * Els traçats d'una colla d'itineraris, cadascun enllaçat a la seva fitxa.
 *
 * El `<use>` transparent és el que es prem: el traçat fa dos píxels i amb el dit
 * no s'encertaria mai.
 */
export function RoutesMap({ routes, box, codes = [], numbers = false, label }: {
  routes: Route[];
  box: { x: number; y: number; w: number; h: number };
  /** Les comarques que es ressalten. */
  codes?: string[];
  /** El número d'etapa a l'inici de cada una. */
  numbers?: boolean;
  label: string;
}) {
  const { features, projection } = mapOutline();
  const pad = Math.max(box.w, box.h) * 0.03;
  const view = [box.x - pad, box.y - pad, box.w + pad * 2, box.h + pad * 2].map((v) => Math.round(v * 10) / 10);
  const u = Math.max(view[2], view[3]) / 100;
  return (
    <svg viewBox={view.join(' ')} aria-label={label} className="routes-map">
      {features.map((f) => <path key={f.code} d={f.d} className={codes.includes(f.code) ? 'in' : undefined} />)}
      <g transform="scale(.25)">
        {routes.map((r, i) => {
          const m = miniOf(r.slug);
          return m && (
            <Link key={r.slug} href={`/senderisme/rutes/${r.slug}`} className={netClass(r)} aria-label={r.name}>
              <title>{`${r.name} · ${num(r.km, 1)} km`}</title>
              <path id={`t${i}`} d={m.z} />
              <use href={`#t${i}`} />
            </Link>
          );
        })}
      </g>
      {numbers && routes.filter((r, i) => routes.length <= 15 || i === 0 || i === routes.length - 1 || (r.leg ?? 0) % 5 === 0).map((r) => {
        const [x, y] = projectToMap(r.start.lon, r.start.lat, projection);
        return (
          <g key={r.slug} className="num">
            <circle cx={x.toFixed(1)} cy={y.toFixed(1)} r={(u * 1.9).toFixed(2)} />
            <text x={x.toFixed(1)} y={(y + u * 0.8).toFixed(1)} fontSize={(u * 2.3).toFixed(2)}>{r.leg}</text>
          </g>
        );
      })}
    </svg>
  );
}
