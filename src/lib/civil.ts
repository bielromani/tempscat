import 'server-only';
import { snapshot } from './cache-store';
import type { CivilPlan } from './civil-plans';

/**
 * Els plans de Protecció Civil activats, tal com els ha deixat el worker.
 *
 * `checkedAt` és quan es van mirar: amb la llista buida és l'única manera de
 * dir «a les 9.15 no n'hi havia cap» en comptes de «no n'hi ha».
 */
export async function civilPlans(): Promise<{ plans: CivilPlan[]; checkedAt: string | null; source: string } | null> {
  const snap = await snapshot<CivilPlan[]>('civil-plans');
  return snap ? { plans: snap.data, checkedAt: snap.dataTs, source: snap.source } : null;
}
