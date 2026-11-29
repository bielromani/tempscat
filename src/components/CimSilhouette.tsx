import type { Silueta } from '@/lib/cims';

/** La silueta petita d'un cim, per a les targetes. Un punt de cada dos: es veu igual. */
export function CimSilhouette({ s, alt }: { s: Silueta; alt: number }) {
  const W = 200;
  const H = 92;
  const half = (xs: number[]) => xs.filter((_, i) => i % 2 === 0);
  const near = half(s.near);
  const far = half(s.far);
  const lo = Math.min(...near);
  // Un turó baix ha de semblar baix: l'eix no és mai de menys de 700 m.
  const span = Math.max(700, Math.max(...near, alt) - lo) * 1.08;
  const y = (m: number) => Math.round(Math.max(6, 80 - ((m - lo) / span) * 66));
  const path = (xs: number[]) => `M0 ${H}${xs.map((m, i) => `L${Math.round((i / (xs.length - 1)) * W)} ${y(m)}`).join('')}L${W} ${H}Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <path d={path(far)} fill="oklch(50% 0.06 250)" />
      <path d={path(near)} fill="oklch(66% 0.08 240)" />
      <circle cx={W / 2} cy={y(alt)} r="3" fill="#fff" />
    </svg>
  );
}
