import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LocationView } from '@/components/LocationView';
import { describeLocation, metaDescription } from '@/lib/describe';
import {
  breadcrumbs, comarcaOf, entitatsOfMunicipi, locationByPath, locationById,
} from '@/lib/territory';
import { fichaData } from '@/lib/ficha-data';
import { aName, deName, placeName } from '@/lib/format';
import { getLang } from '@/lib/i18n';
import { tr } from '@/lib/lang';
import { JsonLd, breadcrumbLd, graph } from '@/components/JsonLd';
import { alternatesFor } from '@/lib/site';

/**
 * Página de entidad singular o núcleo. ~3.300 rutas.
 *
 * Es la razón de ser del proyecto: competir por "el temps a Lilla" en lugar de
 * por "el tiempo en Barcelona". Ninguna se prerenderiza en el build.
 */
/*
 * Se genera en cada petición, sin ISR, y el CDN de Vercel la guarda cinco
 * minutos: la regla y el porqué están en `next.config.ts`, «Les pàgines amb
 * dades d'ara». Empezó aquí como una prueba el 29 de septiembre de 2026 y
 * desde el 2 de octubre van igual todas las páginas con datos de ahora.
 *
 * Con ISR estas ~3.300 eran las peores: las que menos visitas tienen cada una,
 * así que casi todo el mundo se llevaba la copia vieja —de horas— mientras su
 * visita pagaba la nueva para el siguiente, que a lo mejor no llegaba.
 * Medido con `next start`: 350-500 ms en frío con `fichaData()`.
 */
export const dynamic = 'force-dynamic';

type Params = Promise<{ comarca: string; municipi: string; entitat: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { comarca, municipi, entitat } = await params;
  const loc = locationByPath(`/${comarca}/${municipi}/${entitat}`);
  if (!loc) return {};
  const lang = await getLang();
  const com = comarcaOf(loc);
  const mun = locationById(loc.parentId ?? '');
  return {
    title: tr(
      lang,
      `El temps ${aName(loc.nom)}${mun ? ` (${mun.nom})` : ''} · ${com?.nom ?? 'Catalunya'}`,
      `El tiempo ${aName(loc.nom, lang)}${mun ? ` (${placeName(mun.nom, lang)})` : ''} · ${com?.nom ?? 'Cataluña'}`,
    ),
    description: com ? metaDescription(loc, com, lang) : undefined,
    alternates: alternatesFor(loc.path),
  };
}

export default async function EntitatPage({ params, searchParams }: {
  params: Params; searchParams: Promise<{ futur?: string }>;
}) {
  const { comarca, municipi, entitat } = await params;
  const loc = locationByPath(`/${comarca}/${municipi}/${entitat}`);
  if (!loc) notFound();
  const lang = await getLang();

  const com = comarcaOf(loc);
  if (!com) notFound();

  const municipiLoc = locationByPath(`/${comarca}/${municipi}`) ?? null;
  const siblings = entitatsOfMunicipi(loc.municipiCodi!).filter((s) => s.id !== loc.id);

  const data = await fichaData(loc, lang, (await searchParams).futur === '1');

  return (
    <>
      <LocationView
        {...data}
        loc={loc}
        comarca={com}
        breadcrumbs={breadcrumbs(loc, lang)}
        siblings={siblings}
        siblingsLabel={lang === 'es'
          ? (loc.level === 'barri'
            ? `Otros barrios ${deName(municipiLoc?.nom ?? '', lang)} con su propio tiempo`
            : municipiLoc ? `Otros núcleos ${deName(municipiLoc.nom, lang)}` : 'Otros núcleos del municipio')
          : (loc.level === 'barri'
            ? `Altres barris ${deName(municipiLoc?.nom ?? '')} amb el temps propi`
            : municipiLoc ? `Altres nuclis ${deName(municipiLoc.nom)}` : 'Altres nuclis del municipi')}
        neighbours={[]}
        neighboursLabel=""
        description={describeLocation(loc, com, municipiLoc, siblings, lang) + (
          // D'on surt el barri: el de Barcelona és de l'Ajuntament, la resta d'OSM (ODbL).
          loc.geocodeSource === 'osm'
            ? tr(lang, ' El contorn del barri és d’OpenStreetMap i els seus col·laboradors (ODbL).',
              ' El contorno del barrio es de OpenStreetMap y sus colaboradores (ODbL).')
            : loc.level === 'barri' ? tr(lang, ' Els barris són els de l’Ajuntament de Barcelona (Open Data BCN).',
              ' Los barrios son los del Ajuntament de Barcelona (Open Data BCN).') : ''
        )}
        lang={lang}
      />
      <JsonLd data={graph(
        {
          '@type': 'Place',
          name: placeName(loc.nom, lang),
          containedInPlace: municipiLoc
            ? { '@type': 'AdministrativeArea', name: municipiLoc.nom }
            : { '@type': 'AdministrativeArea', name: com.nom },
          geo: loc.lat != null ? {
            '@type': 'GeoCoordinates',
            latitude: loc.lat, longitude: loc.lon, elevation: loc.altitud,
          } : undefined,
        },
        breadcrumbLd(breadcrumbs(loc, lang), lang),
      )} />
    </>
  );
}
