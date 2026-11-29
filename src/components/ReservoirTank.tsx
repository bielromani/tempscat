import { num } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { reservoirColor, reservoirName, type Reservoir } from '@/lib/water';

/*
 * La vall del dibuix: 120 d'ample al fons, 210 a dalt i 100 d'alçada, amb el
 * vessant a l'esquerra i la presa a la dreta. El percentatge és de volum i no
 * d'alçada, així que es dibuixa en àrea: la part blava és aquell percentatge de
 * la vall. Amb l'alçada, un pantà al 50 % sortiria amb menys de mitja aigua.
 */
const FULL = 16_500;
function levelOf(pct: number): number {
  const area = (Math.max(0, Math.min(100, pct)) / 100) * FULL;
  return (-120 + Math.sqrt(14_400 + 1.8 * area)) / 0.9;
}

const TOP = 18;
const FLOOR = TOP + 100;
const y = (h: number) => Math.round((FLOOR - h) * 10) / 10;
const x = (h: number) => Math.round((110 - 0.9 * h) * 10) / 10;

/** Un embassament en secció, ple fins on toca, amb la ratlla de fa trenta dies. */
export function ReservoirTank({ r, lang }: { r: Reservoir; lang: Lang }) {
  if (r.pct == null) return null;
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const h = levelOf(r.pct);
  const past = r.pct30d != null ? levelOf(r.pct30d) : null;
  const label = t(`${num(r.pct, 1)} % de volum embassat`, `${num(r.pct, 1)} % de volumen embalsado`);
  const before = r.pct30d != null ? t(`; fa 30 dies, ${num(r.pct30d, 1)} %`, `; hace 30 días, ${num(r.pct30d, 1)} %`) : '';
  return (
    <svg viewBox="0 0 300 130" className="tank" role="img" aria-label={label + before}>
      <path className="air" d={`M20 ${TOP}L110 ${FLOOR}H230V${TOP}z`} />
      <path d={`M${x(h)} ${y(h)}L110 ${FLOOR}H230V${y(h)}z`} style={{ fill: reservoirColor(r.pct) }} />
      <path className="surface" d={`M${x(h)} ${y(h)}H230`} />
      <path className="rock" d={`M0 8Q12 8 20 ${TOP}L110 ${FLOOR}H300V130H0z`} />
      <path className="dam" d="M230 10H244L268 118H230z" />
      {past != null && Math.abs(r.pct - (r.pct30d ?? 0)) >= 1 && (
        <>
          <path className="past" d={`M${x(past)} ${y(past)}H230`} />
          <text x="225" y={past > h ? y(past) - 4 : y(past) + 13} textAnchor="end">{t('fa 30 dies', 'hace 30 días')}</text>
        </>
      )}
    </svg>
  );
}

/**
 * Els dipòsits de costat, cadascun tan ample com l'aigua que hi cap.
 *
 * Els percentatges sols enganyen: Foix ple són quatre hectòmetres i Susqueda a
 * mitges, més de cent. Amb l'amplada de la capacitat i l'alçada del percentatge,
 * l'aigua de debò és la superfície pintada.
 */
export function TankRow({ list, lang }: { list: Reservoir[]; lang: Lang }) {
  const tanks = list
    .filter((r) => (r.pct ?? 0) > 0 && r.volumeHm3 != null)
    .map((r) => ({ r, pct: r.pct as number, cap: (r.volumeHm3 as number) / ((r.pct as number) / 100) }))
    .sort((a, b) => b.cap - a.cap);
  const all = tanks.reduce((s, k) => s + k.cap, 0);
  return (
    <div className="scroll-x">
      <ul className="tank-row">
        {tanks.map(({ r, pct, cap }) => {
          const small = cap / all < 0.08;
          return (
            <li key={r.code} style={{ flexGrow: Math.round(cap * 10) }} data-small={small ? '' : undefined}>
              <a href={`#e-${r.code}`} title={`${reservoirName(r.name, lang)}: ${num(pct, 1)} %, ${num(r.volumeHm3, 1)} / ${num(cap, 0)} hm³`}>
                <span className="box">
                  <i style={{ height: `${Math.min(100, pct)}%`, background: reservoirColor(pct) }} />
                  <b className="tnum">{num(pct, 0)}{small ? '' : ' %'}</b>
                </span>
                <span className="name">{reservoirName(r.name, lang)}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
