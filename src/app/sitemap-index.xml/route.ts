import { headers } from 'next/headers';
import { SITEMAP_KINDS } from '../sitemap';
import { ES_PUBLIC, absolute } from '@/lib/site';
import { langFromHost } from '@/lib/lang';

/**
 * L'índex de sitemaps a `/sitemap.xml`.
 *
 * `generateSitemaps()` publica `/sitemap/{tipus}.xml` però no cap índex, i
 * `/sitemap.xml` donava un 404. `robots.txt` ja els llista tots, però moltes
 * eines —i qui escriu l'adreça a mà— van primer aquí. És la mateixa llista que
 * `robots.ts`, i per això surt del mateix `SITEMAP_KINDS`. El castellà, mentre
 * no es publiqui, dona un índex buit, com el seu `robots.txt`.
 *
 * Viu a `/sitemap-index.xml` i `next.config.ts` hi porta `/sitemap.xml`: posada
 * allà directament, Next diu que xoca amb `sitemap.ts` i no arrenca cap pàgina.
 */
export async function GET(): Promise<Response> {
  const lang = langFromHost((await headers()).get('host'));
  const kinds = lang === 'es' && !ES_PUBLIC ? [] : SITEMAP_KINDS;
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + kinds.map((k) => `  <sitemap><loc>${absolute(`/sitemap/${k}.xml`, lang)}</loc></sitemap>\n`).join('')
    + '</sitemapindex>\n';
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
