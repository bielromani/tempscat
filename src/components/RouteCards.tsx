import Link from '@/components/Link';
import { hoursText, refApart, routeHours, type Route } from '@/lib/routes';
import { miniOf } from '@/lib/routes-mini';
import { int, num } from '@/lib/format';

/** El color de les marques: blanc i vermell els GR, blanc i groc els PR, blanc i verd els SL. */
const NET: Record<string, string> = { nwn: 'gr', rwn: 'pr', lwn: 'sl' };
export function netClass(r: Route): string {
  return NET[r.network] ?? 'sl';
}

/** El perfil en petit. Cada altura és un pas de sis unitats. */
export function RouteSpark({ slug }: { slug: string }) {
  const p = miniOf(slug)?.p;
  if (!p) return null;
  const d = `M0 56V${48 - p[0]}${p.slice(1).map((v, i) => `l6 ${p[i] - v}`).join('')}V56z`;
  return <svg viewBox="0 0 192 56" preserveAspectRatio="none" aria-hidden="true"><path d={d} /></svg>;
}

/**
 * Els itineraris en targetes, amb el perfil dibuixat.
 *
 * L'estil és tot a `.route-grid`, i les targetes no porten cap classe que no
 * sigui la de la xarxa: una pàgina de zona en té més de cent.
 */
export function RouteCards({ routes }: { routes: Route[] }) {
  return (
    <ul className="route-grid">
      {routes.map((r) => (
        <li key={r.slug} className={netClass(r)}>
          <Link href={`/senderisme/rutes/${r.slug}`}>
            <RouteSpark slug={r.slug} />
            <b>{r.name}</b>
            <small>
              {[
                refApart(r),
                `${num(r.km, 1)} km`,
                r.ascentM != null && `+${int(r.ascentM)} m`,
                hoursText(routeHours(r)),
                r.maxM != null && `↑ ${int(r.maxM)} m`,
              ].filter(Boolean).map((x) => String(x).replace(/ /g, '\u00a0')).join(' · ')}
            </small>
          </Link>
        </li>
      ))}
    </ul>
  );
}
