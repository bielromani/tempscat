/**
 * Els plans de Protecció Civil activats: què vol dir cada un i quins diuen
 * alguna cosa del temps.
 *
 * Ho llegeixen el worker (`scripts/workers/civil-plans.ts`) i la pàgina, així
 * que **no importa res**. Vegeu «Código compartido» a AGENTS.md.
 *
 * ## La font
 *
 * `wj9c-j6vf`, de la Direcció General de Protecció Civil, amb la llicència
 * oberta de la Generalitat (la mateixa que la XEMA). Una fila per pla i fase, i
 * **cap fila** quan no n'hi ha cap d'activat, que és el més normal. La forma de
 * les files es va treure de còpies d'Internet Archive de dies amb plans
 * activats —l'INUNCAT en emergència el 2 d'octubre de 2026, l'INFOCAT el 3 de
 * juliol, el NEUCAT el 16 de gener—, perquè el dia que es va escriure això no
 * n'hi havia cap:
 *
 *   { plaicona: { url }, plaacronim: "INUNCAT", planom: "INUNCAT",
 *     plafase: "EMERGÈNCIA", plaactivat: "SI", fasedatahora: "02/10/2026 08:25",
 *     comunicatpdf: { url }, descripcio: "SMP Intensitat 1 i 2 d'Octubre" }
 *
 * Un mateix pla pot sortir dos cops, en dues fases, a la vegada: aquell 2
 * d'octubre l'INUNCAT era en alerta per la conca de l'Ebre i en emergència per
 * la pluja intensa. `fasedatahora` és hora de Madrid.
 *
 * ## Per què no surten tots a la fitxa d'un poble
 *
 * La font no diu on: no porta ni comarca ni zona. Un pla de risc meteorològic
 * —inundacions, vent, neu, allaus— s'activa per a tot el país o gairebé, i
 * dir-lo a cada fitxa és cert. Un INFOCAT, en canvi, s'activa per un incendi
 * concret, i a la fitxa d'un poble de l'altra punta semblaria que el foc és a
 * tocar. Tots surten a `/avisos`; a la fitxa, només els del temps i només en
 * alerta o emergència: una prealerta no activa el pla.
 */

export type CivilPhase = 'prealerta' | 'alerta' | 'emergencia';

export interface CivilPlan {
  /** «INUNCAT», tal com el porta la font. */
  acronym: string;
  phase: CivilPhase;
  /** Quan va entrar en aquesta fase, en ISO UTC. Null si la font no en porta o no s'entén. */
  since: string | null;
  /** El text del CECAT, en català i tal com ve. Pot ser buit. */
  text: string;
  /** El comunicat oficial en PDF, si n'hi ha. */
  pdf: string | null;
}

export const PHASE_RANK: Record<CivilPhase, number> = { prealerta: 1, alerta: 2, emergencia: 3 };

/** «EMERGÈNCIA», «Alerta», «PREALERTA» → la fase. La font les escriu en majúscules i amb accent. */
export function phaseOf(raw: string | null | undefined): CivilPhase | null {
  const s = (raw ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
  if (s === 'PREALERTA') return 'prealerta';
  if (s === 'ALERTA') return 'alerta';
  if (s === 'EMERGENCIA') return 'emergencia';
  return null;
}

/** Què cobreix cada pla, per al lector. Un pla que no sigui aquí surt només amb la sigla. */
const WHAT: Record<string, { ca: string; es: string }> = {
  INUNCAT: { ca: 'inundacions', es: 'inundaciones' },
  VENTCAT: { ca: 'vent', es: 'viento' },
  NEUCAT: { ca: 'neu', es: 'nieve' },
  ALLAUCAT: { ca: 'allaus', es: 'aludes' },
  INFOCAT: { ca: 'incendis forestals', es: 'incendios forestales' },
  SISMICAT: { ca: 'terratrèmols', es: 'terremotos' },
  CAMCAT: { ca: 'contaminació marina', es: 'contaminación marina' },
  TRANSCAT: { ca: 'transport de mercaderies perilloses', es: 'transporte de mercancías peligrosas' },
  RADCAT: { ca: 'risc radiològic', es: 'riesgo radiológico' },
  PLASEQCAT: { ca: 'accidents químics', es: 'accidentes químicos' },
  AEROCAT: { ca: 'accidents aeris', es: 'accidentes aéreos' },
  PROCICAT: { ca: 'emergències generals', es: 'emergencias generales' },
};

export function planWhat(acronym: string, lang: 'ca' | 'es'): string | null {
  return WHAT[acronym.toUpperCase()]?.[lang] ?? null;
}

const SMP_WHAT: Record<string, { ca: string; es: string }> = {
  vent: { ca: 'vent', es: 'viento' },
  pluja: { ca: 'pluja', es: 'lluvia' },
  neu: { ca: 'neu', es: 'nieve' },
  calor: { ca: 'calor', es: 'calor' },
  fred: { ca: 'fred', es: 'frío' },
  mar: { ca: 'estat de la mar', es: 'estado del mar' },
};
const MONTHS_CA = ['de gener', 'de febrer', 'de març', "d'abril", 'de maig', 'de juny', 'de juliol', "d'agost", 'de setembre', "d'octubre", 'de novembre', 'de desembre'];
const MONTHS_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * El text del CECAT en paraules, quan és el codi d'un avís del Meteocat.
 *
 * La font sovint porta només «SMP Vent 2/6 dia 11/12»: la situació
 * meteorològica de perill (SMP) del Meteocat, el fenomen, el grau sobre sis i
 * el dia. Escrit tal qual, a la fitxa d'un poble es llegia com a jerga. Si el
 * text no té aquesta forma, es torna tal com ve: no s'endevina res.
 */
export function planTextHuman(text: string, lang: 'ca' | 'es'): string {
  const m = /^\s*SMP\s+(\p{L}+)\s+(\d)\s*\/\s*6\s+dia\s+(\d{1,2})\/(\d{1,2})\s*\.?\s*$/iu.exec(text);
  if (!m) return text;
  const what = SMP_WHAT[m[1].toLowerCase()];
  const day = Number(m[3]);
  const month = Number(m[4]);
  if (!what || month < 1 || month > 12) return text;
  return lang === 'es'
    ? `Por un aviso de situación meteorológica de peligro del Meteocat por ${what.es}, de grado ${m[2]} sobre 6, para el ${day} de ${MONTHS_ES[month - 1]}.`
    : `Per un avís de situació meteorològica de perill del Meteocat per ${what.ca}, de grau ${m[2]} sobre 6, per al ${day} ${MONTHS_CA[month - 1]}.`;
}

export function phaseName(p: CivilPhase, lang: 'ca' | 'es'): string {
  if (p !== 'emergencia') return p;
  return lang === 'es' ? 'emergencia' : 'emergència';
}

/** Els plans de risc meteorològic. Vegeu la capçalera. */
const WEATHER_PLANS = new Set(['INUNCAT', 'VENTCAT', 'NEUCAT', 'ALLAUCAT']);

/**
 * El PROCICAT és el pla general, i s'activa tant per una onada de calor com per
 * una fuita de gas. Només compta com a meteorològic si el text ho diu.
 */
const WEATHER_WORDS = /calor|fred|glaç|gela|temperatur|tempest|pluj|vent|neu|nevad/i;

/** Si el pla diu alguna cosa del temps a qualsevol lloc de Catalunya. */
export function isWeatherPlan(p: CivilPlan): boolean {
  const a = p.acronym.toUpperCase();
  return WEATHER_PLANS.has(a) || (a === 'PROCICAT' && WEATHER_WORDS.test(p.text));
}

/** Els que van a la fitxa d'un poble, del més greu al menys. */
export function plansForPlace(plans: readonly CivilPlan[]): CivilPlan[] {
  return plans
    .filter((p) => p.phase !== 'prealerta' && isWeatherPlan(p))
    .sort((a, b) => PHASE_RANK[b.phase] - PHASE_RANK[a.phase]);
}

/** El text de la font, net: porta guions i espais penjats al final («Incendi vegetació - »). */
export function cleanText(raw: string | null | undefined): string {
  return (raw ?? '').replace(/[\s\-–·,;:]+$/u, '').replace(/\s+/g, ' ').trim();
}
