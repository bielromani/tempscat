import { deNumber, int, num } from '@/lib/format';
import { gustColor, temperatureColor, waveColor } from '@/lib/scales';
import { projectToMap, type MapProjection } from '@/lib/mercator';
import type { MapFeature } from '@/lib/map';
import { flagStyle } from '@/lib/sea';
import { tr, type Lang } from '@/lib/lang';

/**
 * La costa, amb la temperatura de l'aigua a cada tram.
 *
 * ## Per què el mapa el fan els punts del model i no les platges
 *
 * Perquè és el que sempre hi és. Les 229 platges del registre només porten
 * bandera **quan hi ha socorrista de servei**, i fora de temporada no n'hi ha
 * cap: un mapa de banderes seria un mapa buit vuit mesos l'any. Els vint punts
 * del model cobreixen tota la costa i totes les hores, i porten el que es va a
 * mirar —quina aigua hi ha i quina onada— també al gener a les tres de la nit.
 *
 * I són vint, no dos-cents vint-i-nou. Dibuixant les platges, la Costa Brava
 * seria una taca: entre Blanes i Portbou n'hi ha desenes en trenta
 * quilòmetres, i els punts se solaparien fins a no poder-ne clicar cap. Vint
 * punts repartits al llarg de dos-cents cinquanta quilòmetres de costa es
 * llegeixen d'un cop.
 *
 * Les banderes **sí** que hi surten quan n'hi ha: un anell de color al voltant
 * del punt més proper, que és informació de veritat i no substitueix res.
 *
 * ## El mar es pinta on hi ha mar, i no a tot el que sobra
 *
 * Un mapa de la costa on el mar és del color del fons no es llegeix com un
 * mapa. Però omplir de blau tot el que queda fora del contorn de Catalunya
 * **pinta l'Aragó i França de mar**, i això no és un detall d'estil: és una
 * falsedat en un mapa, que és el pitjor lloc per posar-ne una.
 *
 * El polígon del mar surt dels vint punts del model. Cada punt és a uns cinc
 * quilòmetres de la costa, així que desplaçant-los cap a l'interior queda una
 * línia que va **per terra** — i com que els polígons de les comarques es
 * dibuixen a sobre, aquell excés queda tapat. La direcció d'interior no és a
 * ull: surt de la perpendicular a la costa en cada punt, tria la banda que
 * apunta al centre del país. Del primer punt es puja recte fins al caire nord
 * i de l'últim es baixa recte fins al caire sud, que és on hi ha mar de veritat
 * a banda i banda.
 *
 * ## Cap línia de JavaScript
 *
 * SVG del servidor. Cada punt és un `<a>` d'SVG que porta a la targeta del seu
 * tram, i el `<title>` de dins fa de globus amb
 * el ratolí. Un mapa que no es pot clicar és una il·lustració.
 */

export interface CoastPoint {
  id: string;
  lat: number;
  lon: number;
  /** La platja més propera, que és com se'n diu el tram. */
  near: string;
  sst: number | null;
  wave: number | null;
  /** Bandera vigent de la platja d'aquell tram, quan n'hi ha. */
  flag: string | null;
  /** On porta: la targeta del tram. */
  href: string;
  /** D'on ve l'onada, en graus, i el vent mesurat. Per al mapa de navegar. */
  waveDir?: number | null;
  wind?: { direction: number; gust: number } | null;
}

export function CoastMap({
  outline, projection, width, height, points, lang, mode = 'sst',
}: {
  /** Què es dibuixa: la temperatura de l'aigua, o l'onada i el vent amb fletxes. */
  mode?: 'sst' | 'wave';
  outline: MapFeature[];
  projection: MapProjection;
  width: number;
  height: number;
  points: CoastPoint[];
  lang: Lang;
}) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const temps = points.map((p) => p.sst).filter((v): v is number => v != null);

  /*
   * El marge, perquè els punts no quedin tallats.
   *
   * La caixa del build és la de la costa inclosa, i el punt de Portbou cau a
   * 982 de 1.000: amb un cercle de 18 i un anell de 24, la meitat en sortia.
   */
  const PAD = 30;
  // Les xifres van mar endins, i a la dreta i a baix els cal lloc.
  const SEAWARD = 62;

  const placed = points.map((p) => {
    const [x, y] = projectToMap(p.lon, p.lat, projection);
    return { ...p, x, y };
  });

  /*
   * El polígon del mar.
   *
   * `INLAND` són les unitats que cada punt es desplaça cap a terra. Amb 5 km de
   * distància a la costa i una escala d'unes 4,8 unitats per quilòmetre, 60 hi
   * entra de sobres — i sobrar-se és el que toca: el que quedi per terra el
   * tapen els polígons de les comarques, i el que es quedi curt deixaria una
   * franja de paper entre la costa i el mar.
   */
  const INLAND = 60;

  /*
   * Cap a on és terra: al nord-oest, sempre.
   *
   * La costa catalana va de nord-est a sud-oest de cap a cap, així que el mar
   * queda al sud-est i l'interior al nord-oest de qualsevol punt. Amb aquesta
   * referència fixa, la tria de perpendicular no depèn de la forma del país.
   *
   * La primera versió comparava amb el centre de Catalunya, i al delta de
   * l'Ebre fallava: el producte escalar sortia −27 sobre magnituds de
   * centenars, girava la normal cap al mar i el punt d'Alcanar es quedava
   * dibuixat damunt del paper, fora del blau. Un centroide no diu on és
   * l'interior quan el punt és a la cantonada del mapa.
   */
  const INLAND_DIR = [-1, -1];

  const tangentAt = (i: number) => {
    const a = placed[Math.max(0, i - 1)];
    const b = placed[Math.min(placed.length - 1, i + 1)];
    const [tx, ty] = [b.x - a.x, b.y - a.y];
    const len = Math.hypot(tx, ty) || 1;
    return [tx / len, ty / len] as const;
  };

  const edge = placed.map((p, i) => {
    const [tx, ty] = tangentAt(i);
    // Les dues perpendiculars; es queda la que va cap endins.
    let [nx, ny] = [-ty, tx];
    if (INLAND_DIR[0] * nx + INLAND_DIR[1] * ny < 0) [nx, ny] = [-nx, -ny];
    return [p.x + nx * INLAND, p.y + ny * INLAND] as const;
  });

  /*
   * Els dos extrems s'allarguen per la tangent, no en recte.
   *
   * Tallant en vertical, el punt del delta es quedava fora del mar: la costa
   * segueix cap al sud-oest fins a Alcanar i el model no hi arriba. I al nord,
   * un tall vertical hauria deixat una cantonada recta enmig del Golf de Roses.
   * Allargant la direcció que ja porta la costa, el mar acaba on ha d'acabar.
   *
   * S'allarga molt més enllà de la caixa: el `viewBox` ja retalla, i així no
   * cal calcular per quin caire surt.
   */
  // Les xifres que hi caben grosses; les altres són a la targeta, a un toc.
  const shown = new Set<string>();
  let lastLabel: { x: number; y: number } | null = null;
  for (const p of placed) {
    if (lastLabel && Math.hypot(p.x - lastLabel.x, p.y - lastLabel.y) < 92) continue;
    shown.add(p.id);
    lastLabel = p;
  }

  const FAR = 3000;
  const t0 = tangentAt(0);
  const tN = tangentAt(placed.length - 1);
  const head = edge[0];
  const tail = edge[edge.length - 1];

  const seaPath = [
    `M ${(head[0] - t0[0] * FAR).toFixed(0)} ${(head[1] - t0[1] * FAR).toFixed(0)}`,
    ...edge.map(([x, y]) => `L ${x.toFixed(0)} ${y.toFixed(0)}`),
    `L ${(tail[0] + tN[0] * FAR).toFixed(0)} ${(tail[1] + tN[1] * FAR).toFixed(0)}`,
    `L ${width + FAR} ${height + FAR}`,
    `L ${width + FAR} ${-FAR}`,
    'Z',
  ].join(' ');

  return (
    <figure className="m-0">
      <svg
        viewBox={`${-PAD} ${-PAD} ${width + PAD + 90} ${height + PAD + 90}`}
        role="img"
        aria-label={
          temps.length
            ? t(
              `Mapa de la costa catalana: l'aigua va de ${num(Math.min(...temps), 1)} a ${num(Math.max(...temps), 1)} graus`,
              `Mapa de la costa catalana: el agua va de ${num(Math.min(...temps), 1)} a ${num(Math.max(...temps), 1)} grados`,
            )
            : 'Mapa de la costa catalana'
        }
        className="geomap block h-auto w-full"
      >
        {/* El mar, a sota de tot, i només on n'hi ha. */}
        <path d={seaPath} fill="var(--sea)" />

        {/* La terra. Un sol color: aquí la dada és a l'aigua. */}
        {outline.map((f) => (
          <path
            key={f.code}
            d={f.d}
            fill="var(--land)"
            stroke="var(--surface)"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        ))}

        {placed.map((p, i) => {
          const style = p.flag ? flagStyle(p.flag, lang) : null;
          // Cap a mar: al contrari de la perpendicular que fa la vora del blau.
          const [nx, ny] = [(p.x - edge[i][0]) / INLAND, (p.y - edge[i][1]) / INLAND];
          const tip = [
            p.near,
            p.sst != null && `${num(p.sst, 1)} °C`,
            p.wave != null && (lang === 'es' ? `ola de ${num(p.wave, 1)} m` : `onada ${deNumber(num(p.wave, 1))} m`),
            p.wind && `${t('ratxa', 'racha')} ${int(p.wind.gust)} km/h`,
            style && `bandera ${style.label.toLowerCase()}`,
          ].filter(Boolean).join(' · ');
          const v = mode === 'sst' ? p.sst : p.wave;
          const fill = v == null ? 'var(--surface-2)' : mode === 'sst' ? temperatureColor(v) : waveColor(v);
          return (
            <a key={p.id} href={p.href}>
              <circle cx={p.x + nx * 30} cy={p.y + ny * 30} r="46" fill="transparent" />
              {style && <circle cx={p.x} cy={p.y} r={22} fill="none" stroke={style.color} strokeWidth={6} />}
              {mode === 'wave' && p.waveDir != null ? (
                // La fletxa va cap on va l'onada; la direcció del model és d'on ve.
                <path
                  d="M0 -25L14 14L0 6L-14 14z"
                  transform={`translate(${p.x.toFixed(0)} ${p.y.toFixed(0)}) rotate(${Math.round(p.waveDir + 180)})`}
                  fill={fill}
                />
              ) : (
                <circle cx={p.x} cy={p.y} r={15} fill={fill} stroke="oklch(100% 0 0 / 0.8)" strokeWidth={2} />
              )}
              {mode === 'wave' && p.wind && (
                <path
                  d="M0 -30V24M0 -30L-10 -14M0 -30L10 -14"
                  transform={`translate(${(p.x - nx * 74).toFixed(0)} ${(p.y - ny * 74).toFixed(0)}) rotate(${Math.round(p.wind.direction + 180)})`}
                  fill="none" stroke={gustColor(p.wind.gust)} strokeWidth={5} strokeLinecap="round"
                />
              )}
              {v != null && shown.has(p.id) && (
                <text
                  x={p.x + nx * SEAWARD}
                  y={p.y + ny * SEAWARD}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={42}
                  fontWeight={650}
                  fill="#fff"
                >
                  {num(v, mode === 'sst' ? 0 : 1)}
                </text>
              )}
              <title>{tip}</title>
            </a>
          );
        })}
      </svg>

      <figcaption className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
        {mode === 'wave' ? t(
          "Al mar, l'onada: cap on va i quants metres fa, del model de mar obert. A terra, la fletxa és el vent mesurat a l'estació més propera. Premeu un tram per veure'l.",
          'En el mar, la ola: hacia dónde va y cuántos metros tiene, del modelo de mar abierto. En tierra, la flecha es el viento medido en la estación más cercana. Pulse un tramo para verlo.',
        ) : t(
          "La temperatura de l'aigua en graus, del model, a uns cinc quilòmetres de la costa. L'anell de color, quan hi és, és la bandera vigent de la platja d'aquell tram. Premeu-ne un per veure'l.",
          'La temperatura del agua en grados, del modelo, a unos cinco kilómetros de la costa. El anillo de color, cuando aparece, es la bandera vigente de la playa de ese tramo. Pulse uno para verlo.',
        )}
      </figcaption>
    </figure>
  );
}
