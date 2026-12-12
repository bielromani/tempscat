import { dateShort, int, num } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { CLOSE_C, OURS, RIVALS, type RivalsWindow } from '@/lib/verify';

/**
 * L'error de la màxima i de la mínima, d'aquest web i de qui publica la seva
 * predicció, a un, dos i tres dies.
 *
 * Totes les barres van amb **la mateixa escala**, també entre la màxima i la
 * mínima: si cada gràfic tingués la seva, la mínima —que tothom encerta
 * menys— semblaria igual de bona. L'ordre és el de l'error, i si guanya un
 * altre, és a dalt.
 */

/** Amb menys dies que aquests, una antelació encara no s'ensenya. */
const MIN_LEAD_DAYS = 14;

const nameOf = (s: string, lang: Lang) =>
  s === OURS ? tr(lang, 'Aquest web', 'Esta web') : RIVALS[s as keyof typeof RIVALS].replace(/ \(.*\)$/, '');

export function RivalsScores({ data, lang }: { data: RivalsWindow; lang: Lang }) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const leadsOf = (v: 'tMax' | 'tMin') => Object.entries(data.vars[v])
    .filter(([, c]) => c.days >= MIN_LEAD_DAYS)
    .sort(([a], [b]) => Number(a) - Number(b));
  const all = (['tMax', 'tMin'] as const).flatMap((v) =>
    leadsOf(v).flatMap(([, c]) => Object.values(c.by).map((x) => x.sumAbs / c.n)));
  if (!all.length) return null;
  const top = Math.max(...all);
  const cases = data.vars.tMax['1']?.n ?? 0;

  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        {(['tMax', 'tMin'] as const).map((v) => (
          <div key={v} className="card">
            <h3 className="card-title">{v === 'tMax' ? t('La màxima', 'La máxima') : t('La mínima', 'La mínima')}</h3>
            {leadsOf(v).map(([lead, c]) => (
              <div key={lead} className="mt-4">
                <h4 className="text-sm text-[var(--muted)]">
                  {lead === '1' ? t('La de demà', 'La de mañana') : t(`A ${lead} dies vista`, `A ${lead} días vista`)}
                </h4>
                <ul className="mt-1.5 space-y-1.5">
                  {Object.entries(c.by)
                    .map(([s, x]) => ({ s, err: x.sumAbs / c.n, close: x.close / c.n }))
                    .sort((a, b) => a.err - b.err)
                    .map(({ s, err, close }) => (
                      <li key={s} className={`grid grid-cols-[6rem_1fr_auto] items-center gap-2 text-sm ${s === OURS ? 'font-semibold text-[var(--ink)]' : ''}`}>
                        <span>{nameOf(s, lang)}</span>
                        <span aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-[var(--line)]">
                          <span
                            className={`block h-full rounded-full ${s === OURS ? 'bg-[var(--accent)]' : 'bg-[var(--muted)]'}`}
                            style={{ width: `${((err / top) * 100).toFixed(1)}%` }}
                          />
                        </span>
                        <span className="tnum text-right">
                          {num(err, 2)} °C
                          <span className="ml-2 inline-block w-10 text-xs font-normal text-[var(--muted)]">{num(close * 100, 0)} %</span>
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="source">
        {t(
          `Error mitjà en graus: com més curta la barra, millor. El percentatge és quantes vegades l'error ha estat de ${CLOSE_C} °C o menys. `
          + `Del ${dateShort(data.from)} al ${dateShort(data.to)}, a ${int(data.stations)} pobles que tenen una estació de la XEMA: `
          + `${int(cases)} màximes de demà comparades, les mateixes per a tothom. Dades del Meteocat (XEMA), © AEMET`
          + `${data.rivals.includes('yrno') ? ', MET Norway (CC BY 4.0)' : ''}${data.rivals.includes('openweather') ? ', OpenWeather' : ''}.`,
          `Error medio en grados: cuanto más corta la barra, mejor. El porcentaje es cuántas veces el error ha sido de ${CLOSE_C} °C o menos. `
          + `Del ${dateShort(data.from, 'es')} al ${dateShort(data.to, 'es')}, en ${int(data.stations)} pueblos que tienen una estación de la XEMA: `
          + `${int(cases)} máximas de mañana comparadas, las mismas para todos. Datos del Meteocat (XEMA), © AEMET`
          + `${data.rivals.includes('yrno') ? ', MET Norway (CC BY 4.0)' : ''}${data.rivals.includes('openweather') ? ', OpenWeather' : ''}.`,
        )}
      </p>
    </>
  );
}
