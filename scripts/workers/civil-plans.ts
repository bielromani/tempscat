/**
 * Worker · els plans de Protecció Civil activats (INUNCAT, VENTCAT, NEUCAT…).
 *
 * Corre a `avisos.yml`, cada quinze minuts, en un pas a part darrere dels
 * avisos de l'AEMET: no necessita cap clau i, si falla, la franja d'avisos de
 * les fitxes ja s'ha publicat igual.
 *
 * La font i per què a la fitxa d'un poble només en surten alguns, a
 * `src/lib/civil-plans.ts`. **Cap fila vol dir cap pla activat**, que és el més
 * normal, i es publica igual: una llista buida és una dada, i és la que fa que
 * una alerta d'ahir deixi de sortir avui.
 */
import { soql } from '../lib/socrata.ts';
import { publish, recordFreshness, reportFailure, syncState, writeSnapshot } from '../lib/store.ts';
import { madridToUtc } from '../../src/lib/format.ts';
import { cleanText, phaseOf, type CivilPlan } from '../../src/lib/civil-plans.ts';

const DATASET = 'wj9c-j6vf';
const SOURCE = 'Direcció General de Protecció Civil · dades obertes';
/** Corre cada quinze minuts; amb una hora sense poder-la llegir, `/estat` ho ha de dir. */
const STALE_MIN = 60;

interface Row {
  plaacronim?: string;
  planom?: string;
  plafase?: string;
  plaactivat?: string;
  fasedatahora?: string;
  comunicatpdf?: { url?: string } | string;
  descripcio?: string;
}

/** «02/10/2026 08:25», hora de Madrid → ISO UTC. */
function sinceOf(raw: string | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2}):(\d{2})/.exec(raw ?? '');
  if (!m) return null;
  return madridToUtc(+m[3], +m[2], +m[1], +m[4], +m[5]).toISOString();
}

function urlOf(v: Row['comunicatpdf']): string | null {
  const u = typeof v === 'string' ? v : v?.url;
  return u && /^https:\/\//.test(u) ? u : null;
}

async function main() {
  await syncState('civil-plans');
  const rows = await soql<Row>(DATASET, { limit: 200 });

  const plans: CivilPlan[] = [];
  const unknown: string[] = [];
  for (const r of rows) {
    const phase = phaseOf(r.plafase);
    const acronym = (r.plaacronim || r.planom || '').trim();
    if (!phase || !acronym) {
      // Una fase que no sabem llegir no s'endevina: es diu i no es publica.
      unknown.push(`${acronym || '?'} «${r.plafase ?? ''}»`);
      continue;
    }
    plans.push({
      acronym,
      phase,
      since: sinceOf(r.fasedatahora),
      text: cleanText(r.descripcio),
      pdf: urlOf(r.comunicatpdf),
    });
  }

  console.log(`Plans de Protecció Civil: ${rows.length} files`);
  for (const p of plans) console.log(`  ${p.acronym.padEnd(10)} ${p.phase.padEnd(11)} ${p.since ?? '—'}  ${p.text}`);
  if (unknown.length) console.warn(`  avís: fases que no s'entenen, fora: ${unknown.join(' · ')}`);

  const now = new Date().toISOString();
  // La font no porta l'hora de la dada: la que val és quan s'ha mirat.
  writeSnapshot('civil-plans', SOURCE, plans, now);
  recordFreshness({
    source: 'civil-plans',
    lastSuccessAt: now,
    lastDataTs: now,
    stalenessLimitMin: STALE_MIN,
    rows: plans.length,
    apiCalls: 1,
  });

  const pub = await publish();
  if (!pub.skipped) console.log(`Publicat: ${pub.uploaded} fitxers`);
}

main().catch((err) => reportFailure({
  source: 'civil-plans', lastSuccessAt: '', lastDataTs: null,
  stalenessLimitMin: STALE_MIN, rows: 0, apiCalls: 0,
}, err));
