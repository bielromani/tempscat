import Link from '@/components/Link';
import { int } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { mapOutline } from '@/lib/map';
import { miniOf, routeZones } from '@/lib/routes-mini';
import { zoneLabel } from '@/lib/zones';

/** On va el rètol de cada zona, en unitats del mapa. La mitjana de les comarques cau sovint damunt d'una altra. */
function center(codes: string[], label: Map<string, [number, number]>): [number, number] {
  const ps = codes.map((c) => label.get(c)).filter((p) => p != null);
  return [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length];
}

/** Catalunya amb tots els camins dibuixats, i cada zona enllaçada a la seva pàgina. */
export function ZonesMap({ lang }: { lang: Lang }) {
  const { features, width, height } = mapOutline();
  const label = new Map(features.map((f) => [f.code, f.label]));
  const zones = routeZones();
  const d = (net: string) => zones.flatMap((z) => z.routes).filter((r) => r.network === net).map((r) => miniOf(r.slug)?.m ?? '').join('');
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="zones-map" aria-label={tr(lang, 'Mapa dels itineraris, per zones', 'Mapa de las rutas, por zonas')}>
      {zones.map((z) => (
        <Link key={z.slug} href={`/senderisme/rutes/zona/${z.slug}`} aria-label={`${zoneLabel(z.name, lang)}: ${z.routes.length}`}>
          {features.filter((f) => z.codes.includes(f.code)).map((f) => <path key={f.code} d={f.d} />)}
        </Link>
      ))}
      <g className="lines">
        <path className="sl" d={d('lwn')} />
        <path className="pr" d={d('rwn')} />
        <path className="gr" d={d('nwn')} />
      </g>
      <g className="names">
        {zones.map((z) => {
          const [x, y] = center(z.codes, label);
          return (
            <g key={z.slug} transform={`translate(${Math.round(x)} ${Math.round(y)})`}>
              <text y="0">{int(z.routes.length)}</text>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
