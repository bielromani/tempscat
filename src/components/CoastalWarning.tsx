import Link from '@/components/Link';
import { endLabel } from '@/lib/warning-when';
import { phenomenonName, zoneName } from '@/lib/warning-labels';
import type { Warning } from '@/lib/warning-stack';
import { tr, type Lang } from '@/lib/lang';

const CAP = { groc: 'yellow', taronja: 'orange', vermell: 'red' } as const;
const RANK = ['groc', 'taronja', 'vermell'];
const LEVEL_ES = { groc: 'amarillo', taronja: 'naranja', vermell: 'rojo' } as const;

/**
 * L'avís de fenòmens costaners de l'AEMET, si n'hi ha.
 *
 * És el que de veritat diu si el mar estarà dolent, i el que es busca abans de
 * baixar a la platja o de sortir del port. Va a dalt de `/mar` i de `/nautica`
 * i és un sol component perquè les dues el diguin igual.
 *
 * Es diu el més alt i, al costat, totes les zones que en tenen: el detall de
 * cada un és a `/avisos`.
 */
export function CoastalWarning({ warnings, lang }: { warnings: Warning[]; lang: Lang }) {
  const coastal = warnings.filter((w) => w.phenomenon === 'CO' && w.level !== 'verd');
  if (!coastal.length) return null;

  const worst = coastal.reduce((a, w) => (RANK.indexOf(w.level) > RANK.indexOf(a.level) ? w : a));
  const zones = [...new Set(coastal.flatMap((w) => w.zones.map((z) => zoneName(z, lang))))];
  const level = worst.level as keyof typeof CAP;
  /*
   * Fins quan: el final de l'últim, no el del més alt. L'AEMET emet un fitxer
   * per dia, així que un avís de dos dies són dos avisos, i agafant el primer la
   * targeta deia «fins divendres a les 23.59» mentre `/avisos` deia «fins
   * dissabte a les 24:00» del mateix avís.
   */
  const lastEnd = coastal.reduce((a, w) => (Date.parse(w.expires) > Date.parse(a) ? w.expires : a), worst.expires);
  const until = endLabel(lastEnd, lang);

  return (
    <Link
      href="/avisos"
      className="card mb-6 flex items-start gap-3 no-underline"
      style={{ borderColor: `var(--cap-${CAP[level]})` }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- icona SVG de 2 kB */}
      <img src={`/icons/w/code-${CAP[level]}.svg`} width={32} height={32} alt="" />
      <span>
        <strong className="block text-[var(--ink)]">
          {lang === 'es'
            ? `Aviso ${LEVEL_ES[level]} por ${phenomenonName('CO', lang).toLowerCase()}`
            : <>Avís {level} per {phenomenonName('CO').toLowerCase()}</>}
        </strong>
        <span className="text-sm text-[var(--ink-2)]">
          {zones.join(' · ')} · {tr(lang, 'fins', 'hasta el')} {until} ›
        </span>
      </span>
    </Link>
  );
}
