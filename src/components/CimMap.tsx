import { External } from './External';
import Link from '@/components/Link';
import type { Cim } from '@/lib/cims';
import { int, placeName } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { cimBox, projectToMap, tileWindow, type MapProjection } from '@/lib/mercator';

// Els mateixos que `scripts/14-basemap-tiles.ts`, com a `RouteMap`.
const ZOOMS = [9, 10, 11, 12, 13, 14];
const MAX_TILES = 12;

/** El mapa topogràfic del voltant d'un cim, amb els altres cims enllaçats. */
export function CimMap({ cim, others, projection, lang }: {
  cim: Cim;
  others: Cim[];
  projection: MapProjection;
  lang: Lang;
}) {
  const view = cimBox(cim.lat, cim.lon, projection);
  const tiles = tileWindow(view, projection, ZOOMS, MAX_TILES);
  const u = view.w / 100;
  // Els altres cims que cauen dins del mapa, sense els que tocarien la vora.
  const shown = others
    .map((o) => { const [x, y] = projectToMap(o.lon, o.lat, projection); return { o, x, y }; })
    .filter(({ x, y }) => x > view.x + u * 3 && x < view.x + view.w - u * 3 && y > view.y + u * 3 && y < view.y + view.h - u * 3);
  const label = tr(lang, `Mapa topogràfic al voltant del cim: ${cim.nom}`, `Mapa topográfico alrededor de la cima: ${cim.nom}`);
  const tri = (x: number, y: number, r: number) =>
    `M${x.toFixed(2)} ${(y - r).toFixed(2)}L${(x + r).toFixed(2)} ${(y + r * 0.8).toFixed(2)}L${(x - r).toFixed(2)} ${(y + r * 0.8).toFixed(2)}Z`;
  const [cx, cy] = projectToMap(cim.lon, cim.lat, projection);
  return (
    <figure className="m-0">
      <svg
        viewBox={`${view.x.toFixed(2)} ${view.y.toFixed(2)} ${view.w.toFixed(2)} ${view.h.toFixed(2)}`}
        aria-label={label}
        className="routemap block h-auto w-full rounded-2xl border border-[var(--line-soft)]"
        style={{ background: 'var(--surface-2)' }}
      >
        {tiles.map((t) => (
          <image
            key={`${t.z}/${t.x}/${t.y}`}
            href={`/base/${t.z}/${t.x}/${t.y}.webp`}
            x={t.px} y={t.py} width={t.pw} height={t.ph}
            preserveAspectRatio="none"
          />
        ))}
        {shown.map(({ o, x, y }) => {
          return (
            <Link key={o.slug} href={`/cims/${o.slug}`} aria-label={`${placeName(o.nom, lang)}, ${int(o.alt)} m`}>
              <circle cx={x} cy={y} r={u * 4.5} fill="transparent" />
              <path d={tri(x, y, u * 2.4)} fill="#1d4ed8" stroke="#fff" strokeWidth={u * 0.7} strokeLinejoin="round">
                <title>{`${placeName(o.nom, lang)}, ${int(o.alt)} m`}</title>
              </path>
            </Link>
          );
        })}
        <path d={tri(cx, cy, u * 3.4)} fill="var(--route)" stroke="#fff" strokeWidth={u * 0.9} strokeLinejoin="round" />
      </svg>
      {lang === 'es' ? (
        <figcaption className="source">
          {shown.length > 0 && 'Los triángulos azules son otras cimas: púlselos para ver su tiempo. '}Mapa base del{' '}
          <External href="https://www.icgc.cat/" className="text-[var(--ink-2)]" plain>
            Institut Cartogràfic i Geològic de Catalunya
          </External>{' '}
          (CC BY); fuera de Cataluña, ©OpenMapTiles y ©OpenStreetMap (ODbL).
        </figcaption>
      ) : (
        <figcaption className="source">
          {shown.length > 0 && 'Els triangles blaus són altres cims: premeu-los per veure’n el temps. '}Mapa base de l&apos;
          <External href="https://www.icgc.cat/" className="text-[var(--ink-2)]" plain>
            Institut Cartogràfic i Geològic de Catalunya
          </External>{' '}
          (CC BY); fora de Catalunya, ©OpenMapTiles i ©OpenStreetMap (ODbL).
        </figcaption>
      )}
    </figure>
  );
}
