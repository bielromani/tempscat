import Link from '@/components/Link';
import { hourSpoken, placeName } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { project } from '@/lib/mercator';
import { VIEW, latOf, lonOf } from '@/lib/radar-grid';
import { comarcaPathsNear, type Location } from '@/lib/territory';
import type { RainNearby as Data } from '@/lib/weather';

/**
 * El radar dins de la fitxa, només quan hi té alguna cosa a dir.
 *
 * Surt si plou, si plou a menys de trenta quilòmetres o si la predicció hi posa
 * pluja en les tres hores següents. La resta de dies no hi és: un mapa de pluja
 * sense pluja no és informació, és soroll a 4.293 pàgines. I si la pluja només
 * la diu la predicció, hi ha la frase i l'enllaç però no el mapa, que sortiria
 * buit.
 *
 * El mapa és un SVG de servidor amb les imatges que el radar ja té publicades:
 * zero JavaScript, i prémer-lo obre `/radar` centrat i ampliat en aquest lloc.
 */

const W_KM = 130;
const H_KM = 78;

const TO = {
  ca: ['al nord', 'al nord-est', "a l'est", 'al sud-est', 'al sud', 'al sud-oest', "a l'oest", 'al nord-oest'],
  es: ['al norte', 'al noreste', 'al este', 'al sureste', 'al sur', 'al suroeste', 'al oeste', 'al noroeste'],
};

/** El pas de la graella on s'arrodoneix el contorn, en unitats del mapa: un píxel i mig de pantalla. */
const STEP = 0.5;

/**
 * Les comarques del voltant en un sol camí petit. Arrodonir a una graella —i no
 * simplificar cada contorn— fa que dues comarques veïnes segueixin compartint
 * la frontera, i el que queda fora de la finestra es clava a la vora, on no es
 * veu. Sense això eren 34 kB més a cada fitxa amb pluja; amb això, en són uns 10.
 */
function thin(paths: string[], b: { x: number; y: number; w: number; h: number }): string {
  const pad = 6;
  const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(hi + pad, Math.max(lo - pad, v)) / STEP);
  let out = '';
  for (const ring of paths.flatMap((d) => d.split('M').slice(1))) {
    let px = NaN;
    let py = NaN;
    let sub = '';
    for (const pair of ring.replace(/Z/g, '').split('L')) {
      const [lx, ly] = pair.split(',').map(Number);
      const qx = clamp(lx, b.x, b.x + b.w);
      const qy = clamp(ly, b.y, b.y + b.h);
      if (qx === px && qy === py) continue;
      sub += sub ? `l${qx - px},${qy - py}` : `M${qx},${qy}`;
      px = qx;
      py = qy;
    }
    if (sub.includes('l')) out += `${sub}Z`;
  }
  return out;
}

/** El que es diu del que ve, quan la previsió del radar hi arriba. */
function soonText(soon: NonNullable<Data['soon']>, lang: Lang): string {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const strong = soon.level >= 3 ? t(', i pot ser forta', ', y puede ser fuerte') : '';
  if (soon.kind === 'now') {
    return soon.endAt
      ? t(`Ara hi plou, i s'hauria d'aturar cap a ${hourSpoken(soon.endAt)}.`, `Ahora llueve, y debería parar hacia ${hourSpoken(soon.endAt, 'es')}.`)
      : t(`Ara hi plou${strong}.`, `Ahora llueve${strong}.`);
  }
  if (soon.kind === 'sure') {
    const when = soon.inMin <= 3
      ? t("d'aquí a pocs minuts", 'en pocos minutos')
      : soon.inMin <= 30
        ? t(`d'aquí a uns ${soon.inMin} minuts, cap a ${hourSpoken(soon.startAt)}`, `en unos ${soon.inMin} minutos, hacia ${hourSpoken(soon.startAt, 'es')}`)
        : t("abans d'una hora", 'antes de una hora');
    return t(`Hi plourà ${when}${strong}.`, `Lloverá ${when}${strong}.`);
  }
  return soon.inMin <= 60
    ? t(`És possible que hi plogui abans d'una hora${strong}.`, `Es posible que llueva antes de una hora${strong}.`)
    : t(`És possible que hi plogui d'aquí a una o dues hores${strong}.`, `Es posible que llueva en una o dos horas${strong}.`);
}

function nearText(d: Data, lang: Lang): string {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  // El cel d'ara ja diu que plou: el radar de la targeta no ho pot negar.
  if (d.wetNow) {
    return d.near && d.near.km <= 4
      ? t('El radar hi veu pluja.', 'El radar ve lluvia aquí.')
      : t('Hi acaba de ploure: ara el radar ja no hi veu pluja.', 'Acaba de llover: ahora el radar ya no ve lluvia aquí.');
  }
  if (d.near) {
    if (d.near.km <= 2) return t('El radar veu pluja a tocar, a menys de 2 km.', 'El radar ve lluvia muy cerca, a menos de 2 km.');
    const to = TO[lang][Math.round(d.near.deg / 45) % 8];
    return t(`La pluja més propera és a ${d.near.km} km, ${to}.`, `La lluvia más cercana está a ${d.near.km} km, ${to}.`);
  }
  return t('El radar no veu pluja a menys de 30 km.', 'El radar no ve lluvia a menos de 30 km.');
}

export function RainNearby({ data, loc, lang }: { data: Data; loc: Location; lang: Lang }) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  if (loc.lat == null || loc.lon == null) return null;
  const { grid } = data;
  const href = `/radar?lloc=${loc.path}${data.preview ? '&futur=1' : ''}`;
  const name = placeName(loc.nom, lang);

  const [cx, cy] = project(grid, loc.lon, loc.lat);
  const pxKm = (2 ** grid.z * grid.size) / (40075 * Math.cos((loc.lat * Math.PI) / 180));
  const w = W_KM * pxKm;
  const h = H_KM * pxKm;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const hits = (ix: number, iy: number, iw: number, ih: number) => ix < x + w && ix + iw > x && iy < y + h && iy + ih > y;
  const images = data.operaTime != null
    ? (() => {
      const [x0, y0] = project(grid, lonOf(VIEW.x0), latOf(VIEW.y0));
      const [x1, y1] = project(grid, lonOf(VIEW.x0 + VIEW.w), latOf(VIEW.y0 + VIEW.h));
      return [{ href: `/radar/p/i-${data.operaTime}.png`, x: x0, y: y0, w: x1 - x0, h: y1 - y0 }];
    })()
    : data.tiles
      .map((tile) => ({
        href: `/radar/t/${data.frameTime}/${grid.z}_${tile.x}_${tile.y}.png`,
        x: (tile.x - grid.x0) * grid.size,
        y: (tile.y - grid.y0) * grid.size,
        w: grid.size,
        h: grid.size,
      }))
      .filter((i) => hits(i.x, i.y, i.w, i.h));
  const outline = thin(comarcaPathsNear(grid, { x, y, w, h }), { x, y, w, h });
  const showMap = data.near != null || data.soon != null;

  return (
    <section className="card" aria-labelledby="h-radar">
      <h2 id="h-radar" className="card-label">
        {/* eslint-disable-next-line @next/next/no-img-element -- icona SVG de 2 kB */}
        <img src="/icons/w/rain.svg" width={22} height={22} alt="" />
        {t('La pluja, al radar', 'La lluvia, en el radar')}
      </h2>
      <p className="mt-2 text-[17px] font-medium text-[var(--ink)]">
        {data.soon ? soonText(data.soon, lang) : nearText(data, lang)}
      </p>
      {data.soon && data.soon.kind !== 'now' && data.modelDry && (
        <p className="mt-1 text-[14px] text-[var(--ink-2)]">
          {t('La predicció no hi posava pluja: ho diu el radar, que la veu venir.', 'La predicción no ponía lluvia: lo dice el radar, que la ve venir.')}
        </p>
      )}
      {data.soon && data.soon.kind !== 'now' && !data.wetNow && data.near && data.near.km > 2 && (
        <p className="mt-1 text-[14px] text-[var(--ink-2)]">{nearText(data, lang)}</p>
      )}
      {!data.soon && data.modelAt && (data.near == null || data.near.km > 2) && (
        <p className="mt-1 text-[14px] text-[var(--ink-2)]">
          {t(`La predicció hi posa pluja cap a ${hourSpoken(data.modelAt)}.`, `La predicción pone lluvia hacia ${hourSpoken(data.modelAt, 'es')}.`)}
        </p>
      )}
      {showMap && (
        <Link href={href} className="mt-3 block overflow-hidden rounded-2xl border border-[var(--line-soft)]">
          <svg
            viewBox={`${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`}
            role="img"
            aria-label={t(`El radar al voltant del lloc a ${hourSpoken(data.at)}`, `El radar alrededor del lugar a ${hourSpoken(data.at, 'es')}`)}
            className="block w-full bg-[#1b2f4d]"
          >
            <g fill="#28405f">
              <path id="rn-land" d={outline} transform={`scale(${STEP})`} />
            </g>
            {images.map((i) => (
              <image key={i.href} href={i.href} x={i.x} y={i.y} width={i.w} height={i.h} preserveAspectRatio="none" opacity={0.85} />
            ))}
            <g fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={0.5 / STEP}>
              <use href="#rn-land" />
            </g>
            <circle cx={cx} cy={cy} r={3} fill="#fff" stroke="#10233f" strokeWidth={1.4} />
            <text
              x={cx} y={cy - 6.5} textAnchor="middle" fontSize={8.5} fontWeight={650}
              fill="#fff" stroke="#10233f" strokeWidth={2.2} paintOrder="stroke"
            >{name}</text>
          </svg>
        </Link>
      )}
      <p className="card-foot">
        <Link href={href}>
          {data.operaTime != null
            ? t('Com es mourà, al radar ›', 'Cómo se moverá, en el radar ›')
            : t("D'on ve i cap on va, al radar ›", 'De dónde viene y hacia dónde va, en el radar ›')}
        </Link>
        {' '}<span className="text-[var(--muted)]">{t(`Imatge de ${hourSpoken(data.at)}.`, `Imagen de ${hourSpoken(data.at, 'es')}.`)}</span>
      </p>
    </section>
  );
}
