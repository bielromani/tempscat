import { External } from './External';
import { civilPlans } from '@/lib/civil';
import { PHASE_RANK, phaseName, planTextHuman, planWhat, plansForPlace, type CivilPlan } from '@/lib/civil-plans';
import { dateTimeLong, deWord } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';

/** Un instant UTC, en l'hora de Madrid que llegeix `dateTimeLong`. */
function local(iso: string): string {
  return new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', 'T');
}

function PlanItem({ p, lang }: { p: CivilPlan; lang: Lang }) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const what = planWhat(p.acronym, lang);
  return (
    <li className={`pc-plan is-${p.phase}`}>
      <p className="pc-head">
        <span className="pc-phase">{phaseName(p.phase, lang)}</span>
        <strong>{p.acronym}</strong>
        {what && <span className="pc-what">{t(`pla ${deWord(what)}`, `plan de ${what}`)}</span>}
      </p>
      {p.text && (() => {
        const human = planTextHuman(p.text, lang);
        // Traduït, en l'idioma de la pàgina; tal com ve, en català.
        return <p className="pc-text" lang={human !== p.text ? lang : 'ca'}>{human}</p>;
      })()}
      <p className="pc-foot">
        {p.since && <span>{t('Des de', 'Desde el')} {dateTimeLong(local(p.since), lang)}</span>}
        {p.pdf && (
          <External href={p.pdf}>{t('Comunicat del CECAT (PDF)', 'Comunicado del CECAT (PDF, en catalán)')}</External>
        )}
      </p>
    </li>
  );
}

/**
 * Els plans de Protecció Civil activats.
 *
 * `fitxa` és la versió de la fitxa d'un poble: només els plans del temps en
 * alerta o emergència, i res si no n'hi ha cap —que és gairebé sempre—.
 * `pagina` els posa tots, també les prealertes, i diu quan es va mirar si no
 * n'hi ha cap. El perquè, a `src/lib/civil-plans.ts`.
 *
 * Llegeix la dada ell mateix: és un fitxer de pocs bytes i així no s'ha de
 * passar per les props de totes les pàgines que fan servir una fitxa.
 */
export async function CivilPlans({ variant, lang }: { variant: 'fitxa' | 'pagina'; lang: Lang }) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const data = await civilPlans();
  if (!data) return null;
  const list = variant === 'fitxa'
    ? plansForPlace(data.plans)
    : [...data.plans].sort((a, b) => PHASE_RANK[b.phase] - PHASE_RANK[a.phase]);
  if (variant === 'fitxa' && list.length === 0) return null;

  return (
    <section className="card pc-card" aria-labelledby={`h-pc-${variant}`}>
      <h2 id={`h-pc-${variant}`} className="card-label">
        {t('Protecció Civil', 'Protección Civil')}
      </h2>
      {list.length === 0 ? (
        <p className="pc-none">
          {t('Ara no hi ha cap pla de Protecció Civil activat.', 'Ahora no hay ningún plan de Protección Civil activado.')}
          {data.checkedAt && (
            <> {t('Comprovat', 'Comprobado el')} {dateTimeLong(local(data.checkedAt), lang)}.</>
          )}
        </p>
      ) : (
        <ul className="pc-list">
          {list.map((p, i) => <PlanItem key={`${p.acronym}-${p.phase}-${i}`} p={p} lang={lang} />)}
        </ul>
      )}
      <p className="source">
        {variant === 'fitxa'
          ? t(
            "Un pla de risc meteorològic s'activa per a tot Catalunya o per a una part, i la font no diu per a quina: les zones i les instruccions són al text i al comunicat del CECAT.",
            'Un plan de riesgo meteorológico se activa para toda Cataluña o para una parte, y la fuente no dice para cuál: las zonas y las instrucciones están en el texto y en el comunicado del CECAT.',
          )
          : t(
            "La prealerta vol dir que se segueix la situació; en alerta i en emergència el pla és activat. La font no diu on: les zones afectades, si n'hi ha, són al comunicat.",
            'La prealerta significa que se sigue la situación; en alerta y en emergencia el plan está activado. La fuente no dice dónde: las zonas afectadas, si las hay, están en el comunicado.',
          )}{' '}
        {t('Direcció General de Protecció Civil, dades obertes.', 'Dirección General de Protección Civil, datos abiertos.')}
      </p>
    </section>
  );
}
