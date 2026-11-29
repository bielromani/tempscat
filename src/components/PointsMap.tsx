import { projectToMap, type MapProjection } from '@/lib/mercator';
import type { MapFeature } from '@/lib/map';

/**
 * Punts damunt del contorn de Catalunya.
 *
 * ## Per què n'hi ha un de sol i no un per pàgina
 *
 * Perquè quatre pàgines temàtiques feien la mateixa pregunta —«on és cada cosa
 * i quant en té»— i cap d'elles la contestava: eren llistes. Embassaments,
 * extrems del dia, qualitat de l'aire i les 189 estacions són el mateix dibuix
 * amb un color diferent, i escrivint-lo quatre vegades s'acaben tenint quatre
 * mapes que no encaixen entre ells.
 *
 * `CoastMap` i `ResortMap` es queden a part a posta: cada un fa una cosa que
 * aquest no ha de fer mai —el polígon del mar, el retall al Pirineu— i
 * doblegar-lo perquè hi cabessin l'hauria convertit en un interruptor de
 * quatre posicions.
 *
 * ## Dos modes, i la frontera és el nombre de punts
 *
 * Amb deu punts es pot escriure el valor a dins i el nom a sota. Amb 189 no:
 * els rètols es trepitgen, i un mapa amb 189 noms superposats amaga
 * exactament el que hauria d'ensenyar. Per això `labels` és una decisió de qui
 * el crida i no una constant d'aquí.
 *
 * ## Res no es mou del seu lloc
 *
 * Els rètols s'escalonen a dalt i a baix quan dos punts són a prop, però el
 * **punt** es queda on és. Desplaçar-lo deu unitats són dos quilòmetres, i un
 * mapa que menteix dos quilòmetres per quedar més bonic segueix mentint. És la
 * mateixa regla que a `ResortMap`.
 */

export interface MapPoint {
  key: string;
  lat: number;
  lon: number;
  /** El color del cercle. El decideix l'escala de cada pàgina. */
  fill: string;
  /** La tinta del text de dins, quan n'hi ha. */
  ink?: string;
  /** El que va dins del cercle. Curt: dues o tres xifres. */
  value?: string;
  /** El que va a sota. Només amb `labels`. */
  label?: string;
  /** El text del `title`, que és el que llegeix qui hi passa per sobre. */
  tip?: string;
  /** Radi. Per defecte, el del mode. */
  r?: number;
}

/** Separació per sota de la qual dos rètols es trepitjarien. */
const APART = 95;

export function PointsMap({
  outline, projection, points, width, height,
  labels = false, values = labels, ariaLabel, footer, maxHeight = 460, scale = 1, view,
}: {
  outline: MapFeature[];
  projection: MapProjection;
  points: MapPoint[];
  /** La mida del `viewBox` del contorn, tal com la publica el build. */
  width: number;
  height: number;
  /** Escriure el nom sota cada punt. Amb més de vint es trepitgen. */
  labels?: boolean;
  /**
   * Escriure el valor dins del cercle.
   *
   * A part dels noms perquè no aguanten el mateix. Setze estacions de muntanya
   * escampades pel Pirineu porten bé el número a dins i malament el nom a
   * sota, i amb un sol interruptor calia triar entre un mapa de colors sense
   * xifres i un de xifres amb els noms encavalcats. Per defecte segueix
   * `labels`, que és el que volen els mapes de pocs punts.
   */
  values?: boolean;
  /** Un retall del mapa, en unitats del `viewBox`. */
  view?: [number, number, number, number];
  ariaLabel: string;
  footer?: React.ReactNode;
  /**
   * Alçada màxima en píxels.
   *
   * El contorn de Catalunya és de 1000 × 990, o sigui quadrat: a l'amplada
   * d'una columna de text són set-cents píxels d'alçada, que en un portàtil és
   * gairebé una pantalla sencera per a un mapa que acompanya una llista. Es
   * limita l'amplada del contenidor en comptes de retallar l'SVG, que és el
   * mateix que fa el mapa del radar a `globals.css`.
   */
  maxHeight?: number;
  /**
   * Quant més grossos es dibuixen els punts i els rètols.
   *
   * El contorn fa 1000 unitats d'ample. A tota l'amplada d'una columna es veu a
   * mida real, però al costat del títol d'una pàgina —la columna de 30 rem de
   * `PageHero`— es dibuixa a escala 0,44, i un número de 15 unitats hi fa 6,6
   * píxels: no es llegeix. Amb `scale={2}` el mapa és el mateix i els rètols
   * tornen a fer entre 11 i 13 píxels. La separació entre rètols creix igual,
   * perquè un rètol més gros també es trepitja abans.
   */
  scale?: number;
}) {
  if (!points.length) return null;

  const placed = points
    .map((p) => {
      const [x, y] = projectToMap(p.lon, p.lat, projection);
      return { ...p, x, y };
    })
    .sort((a, b) => a.x - b.x);

  const r = values ? 17 : 5;
  const apart = APART * scale;

  // A dalt o a baix, segons el veí més proper: el de més amunt, a dalt.
  const sided = placed.map((p) => {
    const near = placed
      .filter((q) => q !== p && Math.abs(q.x - p.x) < apart * 1.6 && Math.abs(q.y - p.y) < apart)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    return { ...p, up: near != null && (p.y < near.y || (p.y === near.y && p.x < near.x)) };
  });
  // Dos rètols a la mateixa alçada i massa a prop s'obren cap enfora.
  const laid = sided.map((p) => {
    const clash = sided.find((q) => q.key !== p.key && q.up === p.up
      && Math.abs(q.x - p.x) < apart && Math.abs(q.y - p.y) < 18 * scale);
    return { ...p, anchor: clash ? (p.x < clash.x ? 'end' as const : 'start' as const) : 'middle' as const };
  });

  return (
    <figure className="m-0" style={{ maxWidth: view ? (maxHeight * view[2]) / view[3] : (maxHeight * width) / height, marginInline: 'auto' }}>
      <svg
        viewBox={view ? view.map(Math.round).join(' ') : `0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        className="block h-auto w-full"
      >
        {outline.map((f) => (
          <path
            key={f.code}
            d={f.d}
            fill="var(--land)"
            stroke="var(--line)"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        ))}

        {laid.map((p) => (
          <g key={p.key}>
            {p.tip && <title>{p.tip}</title>}
            <circle
              cx={p.x} cy={p.y} r={(p.r ?? r) * scale}
              fill={p.fill}
              stroke="oklch(100% 0 0 / 0.85)"
              strokeWidth={(values ? 1.5 : 1) * scale}
            />
            {values && p.value && (
              <text
                x={p.x} y={p.y + 5 * scale}
                textAnchor="middle"
                fontSize={15 * scale}
                fontWeight={600}
                fill={p.ink ?? 'oklch(20% 0.02 250)'}
                className="tnum"
              >
                {p.value}
              </text>
            )}
            {labels && p.label && (
              <text
                x={p.x}
                y={p.up ? p.y - ((p.r ?? r) + 8) * scale : p.y + ((p.r ?? r) + 17) * scale}
                textAnchor={p.anchor}
                fontSize={13 * scale}
                fontWeight={500}
                fill="var(--ink)"
                stroke="var(--paper)"
                strokeWidth={3.5 * scale}
                paintOrder="stroke"
              >
                {p.label}
              </text>
            )}
          </g>
        ))}
      </svg>

      {footer && (
        <figcaption className="mt-2 measure text-xs leading-relaxed text-[var(--muted)]">
          {footer}
        </figcaption>
      )}
    </figure>
  );
}
