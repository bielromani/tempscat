import Link from '@/components/Link';
import { capFirst, comarcaName, int, num, stationShort } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { mapOutline } from '@/lib/map';
import { projectToMap } from '@/lib/mercator';
import { temperatureColor } from '@/lib/scales';
import type { Rankings, StationRow } from '@/lib/rankings';

interface Extreme { key: string; icon: string; label: string; unit: string; decimals: number; rows: StationRow[] }

/**
 * Els extrems del dia, cadascun al seu lloc.
 *
 * Al mapa només hi va el primer de cada cosa, amb la seva xifra; el fons són
 * totes les estacions amb el color de la temperatura d'ara. Dos extrems poden
 * caure al mateix lloc: l'etiqueta del segon es posa a sota, i el punt no es mou.
 */
export function ExtremesMap({ r, lang }: { r: Rankings; lang: Lang }) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const { features, projection, width, height } = mapOutline();
  const s = r.stations;
  const extremes: Extreme[] = [
    { key: 'max', icon: 'thermometer', label: t('Màxima', 'Máxima'), unit: '°', decimals: 1, rows: s.dayMax },
    { key: 'min', icon: 'thermometer', label: t('Mínima', 'Mínima'), unit: '°', decimals: 1, rows: s.dayMin },
    s.rain.length
      ? { key: 'rain', icon: 'raindrops', label: t('Més pluja', 'Más lluvia'), unit: ' mm', decimals: 1, rows: s.rain }
      : { key: 'rain', icon: 'raindrops', label: t('Més pluja en 24 h', 'Más lluvia en 24 h'), unit: ' mm', decimals: 1, rows: s.rain24 ? [s.rain24] : [] },
    { key: 'gust', icon: 'wind', label: t('Ratxa, ara', 'Racha, ahora'), unit: ' km/h', decimals: 0, rows: s.gust },
  ].filter((e) => e.rows.length > 0);
  if (!extremes.length) return null;

  const at = (q: { lat: number; lon: number }) => projectToMap(q.lon, q.lat, projection);
  const placed: Array<[number, number]> = [];
  const pins = extremes.map((e) => {
    const row = e.rows[0];
    const [px, py] = at(row);
    // Al mòbil una etiqueta fa unes 250 × 110 unitats: la primera posició lliure.
    const spot = [-75, 75, -190, 190].find((dy) => py + dy > 40 && py + dy < height - 40
      && placed.every(([qx, qy]) => Math.abs(px - qx) > 250 || Math.abs(py + dy - qy) > 110)) ?? -75;
    placed.push([px, py + spot]);
    return { e, row, px: Math.round(px), py: Math.round(py), spot };
  });
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(2)}%`;

  return (
    <section className="card xmap" aria-label={t('Els extrems del dia al mapa', 'Los extremos del día en el mapa')}>
      <div className="xmap-map">
        <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          {features.map((f) => <path key={f.code} d={f.d} />)}
          {r.now.map((q) => {
            const [cx, cy] = at(q);
            return <circle key={q.codi} cx={Math.round(cx)} cy={Math.round(cy)} r="9" style={{ fill: temperatureColor(q.t) }} />;
          })}
          {pins.map(({ e, px, py, spot }) => (
            <g key={e.key} className={`pin ${e.key}`}>
              <path d={`M${px} ${py}v${spot}`} />
              <circle cx={px} cy={py} r="15" />
            </g>
          ))}
        </svg>
        {pins.map(({ e, row, px, py, spot }) => (
          <Link
            key={e.key}
            href={`/estacions/${row.codi}`}
            className={e.key}
            aria-label={`${e.label}: ${num(row.value, e.decimals)}${e.unit}, ${capFirst(stationShort(row.nom))}`}
            style={{ left: `clamp(2.5rem, ${pct(px, width)}, calc(100% - 2.5rem))`, top: pct(py + spot, height) }}
          >
            <b className="tnum">{num(row.value, e.decimals)}{e.unit}</b>
            <span>{capFirst(stationShort(row.nom))}</span>
          </Link>
        ))}
      </div>
      <ul className="xmap-list">
        {extremes.map((e) => (
          <li key={e.key} className={e.key}>
            <p className="card-label">
              {/* eslint-disable-next-line @next/next/no-img-element -- icona SVG de 2 kB */}
              <img src={`/icons/w/${e.icon}.svg`} width={22} height={22} alt="" />
              {e.label}
            </p>
            <ol>
              {e.rows.slice(0, 3).map((row) => (
                <li key={row.codi}>
                  <span>
                    <Link href={`/estacions/${row.codi}`}>{capFirst(stationShort(row.nom))}</Link>
                    <small>
                      {[row.comarcaNom && comarcaName(row.comarcaNom, lang), row.altitud != null && `${int(row.altitud)} m`].filter(Boolean).join(' · ')}
                    </small>
                  </span>
                  <b className="tnum">{num(row.value, e.decimals)}{e.unit}</b>
                </li>
              ))}
            </ol>
          </li>
        ))}
      </ul>
    </section>
  );
}
