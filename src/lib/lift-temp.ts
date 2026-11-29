/**
 * La temperatura d'un punt més amunt o més avall del lloc de la predicció.
 *
 * ## Per què no n'hi ha prou amb 6,5 °C per quilòmetre
 *
 * Amb el gradient estàndard, la temperatura d'un cim treta de la del poble més
 * proper s'equivocava de **2,0 °C** de mitjana, i de nit gairebé sempre cap al
 * mateix costat: el fred es queda a la vall i el cim sortia dos graus massa
 * fred. La predicció ja porta on és la isozero, que és la temperatura de l'aire
 * lliure en un punt: amb ella es barregen tres estimacions.
 *
 * - el gradient estàndard des del poble;
 * - la recta entre el poble i la isozero, que porta la inversió a dins;
 * - l'aire lliure, sis graus i mig per quilòmetre des de la isozero, que pesa
 *   més com més amunt és el punt: a mil metres de la vall ja no hi mana la vall.
 *
 * Mesurat amb 17 estacions de la XEMA de més de 1.400 m, 28 dies de novembre,
 * de juliol i de febrer de 2026, hora a hora (30.000 comparacions): **1,35 °C**
 * en comptes de 1,99. Millora als tres mesos i a tots els trams de desnivell.
 * Els dos pesos surten d'aquestes mateixes dades, però el mínim és molt pla:
 * movent-los un deu per cent no canvia el resultat.
 *
 * No importa res: ho carreguen la pàgina i les proves.
 */

/** El mateix gradient que `variables.ts`, en graus per metre. */
const LAPSE = 0.0065;
/** Quant pesen la recta fins a la isozero i, a mil metres o més, l'aire lliure. */
const W_LINE = 0.4;
const W_FREE = 0.4;
const FREE_FULL_M = 1000;
/** Fins a quin desnivell arriba la correcció de les estacions de la vall. */
const BIAS_REACH_M = 600;

/**
 * @param t la del lloc, ja corregida amb les estacions
 * @param raw la del model abans d'aquella correcció, si n'hi ha hagut
 */
export function liftTemp(
  t: number | null, fromM: number | null, toM: number, freezingM: number | null, raw: number | null = t,
): number | null {
  if (t == null || raw == null || fromM == null) return null;
  const dz = toM - fromM;
  const std = raw - dz * LAPSE;
  let lifted = std;
  if (dz > 0 && freezingM != null) {
    const free = (freezingM - toM) * LAPSE;
    const line = freezingM > fromM + 300 ? raw * (1 - dz / (freezingM - fromM)) : free;
    const w = W_FREE * Math.min(1, dz / FREE_FULL_M);
    const near = W_LINE * line + (1 - W_LINE) * std;
    // Amb poc desnivell l'aire lliure no hi té res a dir: es fon en comptes de saltar.
    const k = Math.min(1, dz / 250);
    lifted = (1 - k) * std + k * ((1 - w) * near + w * free);
  }
  return Math.round((lifted + (t - raw) * Math.max(0, 1 - Math.abs(dz) / BIAS_REACH_M)) * 10) / 10;
}
