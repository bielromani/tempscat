import { blob, plainJson } from '@/lib/cache-store';
import { OPERA_DIR, OPERA_INDEX, type OperaIndex } from '@/lib/radar-grid';

/**
 * El radar europeu i la previsió, tal com els deixa `radar-nowcast.ts`.
 *
 * `a-<instant>.webp` porta les quaranta-nou imatges en una, `m-<instant>.png`
 * els moviments i `i-<instant>.png` l'última ja pintada. El nom es valida
 * abans de tocar res: acaba concatenat en una ruta del magatzem. Cada volta té
 * el seu instant, així que el fitxer no canvia mai.
 *
 * `index` diu quina és l'última volta: ho pregunta una pàgina que fa estona que
 * és oberta. El CDN el guarda un minut.
 */
export const dynamic = 'force-dynamic';

const NAME_RE = /^([ami])-(\d{9,12})\.(webp|png)$/;

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;

  if (name === 'index') {
    const snap = await plainJson<{ data: OperaIndex }>(OPERA_INDEX);
    if (!snap) return new Response('Not found', { status: 404 });
    return Response.json({ time: snap.data.time }, {
      headers: { 'Cache-Control': 'public, max-age=0', 'Vercel-CDN-Cache-Control': 'max-age=60' },
    });
  }

  const m = NAME_RE.exec(name);
  if (!m) return new Response('Not found', { status: 404 });
  const bytes = await blob(`${OPERA_DIR}/${m[1]}/${m[2]}.${m[3]}`);
  if (!bytes) return new Response('Not found', { status: 404 });
  return new Response(bytes.buffer as ArrayBuffer, {
    headers: {
      'Content-Type': `image/${m[3]}`,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
