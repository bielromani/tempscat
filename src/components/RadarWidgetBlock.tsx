import Link from '@/components/Link';
import { Section } from '@/components/PageHero';
import { placeName } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { RADAR_WIDGET_URL, radarWidgetHash } from '@/lib/radar-widget';
import { absolute } from '@/lib/site';
import type { Location } from '@/lib/territory';

/**
 * El widget del radar, a `/widget#radar`: tres tries, la vista prèvia i el codi.
 *
 * Sense JavaScript: cada opció és un enllaç que torna aquí amb la tria a la
 * consulta, i la pàgina ja és dinàmica. El widget no es genera aquí: és un
 * fitxer fix del magatzem (`src/lib/radar-widget.ts`), i el que canvia d'un
 * codi a un altre és només el fragment de després de `#`.
 */

export type RadarZone = 'catalunya' | 'lloc';

export interface RadarChoice {
  zone: RadarZone;
  zoom: 2 | 3 | 4;
  theme: 'fosc' | 'clar';
}

/** De la consulta a la tria, amb els valors per defecte. El que no s'entén, es deixa al defecte. */
export function radarChoice(sp: { radar?: string; apropa?: string; tema?: string }): RadarChoice {
  const zoom = Number(sp.apropa);
  return {
    zone: sp.radar === 'lloc' ? 'lloc' : 'catalunya',
    zoom: zoom === 2 || zoom === 4 ? zoom : 3,
    theme: sp.tema === 'clar' ? 'clar' : 'fosc',
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function RadarWidgetBlock({ loc, picked, choice, lang }: {
  loc: Location; picked: boolean; choice: RadarChoice; lang: Lang;
}) {
  const t = (ca: string, es: string) => tr(lang, ca, es);
  const name = placeName(loc.nom, lang);
  const local = choice.zone === 'lloc' && loc.lat != null && loc.lon != null;
  const src = RADAR_WIDGET_URL + radarWidgetHash({
    path: local ? loc.path : undefined,
    lon: local ? loc.lon! : undefined,
    lat: local ? loc.lat! : undefined,
    zoom: local ? choice.zoom : 1,
    name: local ? name : undefined,
    theme: choice.theme,
    lang,
  });
  const radarHref = absolute(local ? `/radar?lloc=${loc.path}` : '/radar', lang);
  const linkText = local
    ? t(`Radar de pluja a ${name}`, `Radar de lluvia en ${name}`)
    : t('Radar de pluja de Catalunya', 'Radar de lluvia de Cataluña');
  const title = t('Radar de pluja · TempsCat', 'Radar de lluvia · TempsCat');
  const code = `<iframe src="${esc(src)}" title="${title}" loading="lazy" style="width:100%;max-width:480px;aspect-ratio:1;border:0;border-radius:12px"></iframe>\n`
    + `<p><a href="${esc(radarHref)}">${esc(linkText)}</a></p>`;

  const href = (c: Partial<RadarChoice>) => {
    const n = { ...choice, ...c };
    const q = new URLSearchParams();
    if (picked) q.set('lloc', loc.path);
    if (n.zone === 'lloc') q.set('radar', 'lloc');
    if (n.zone === 'lloc' && n.zoom !== 3) q.set('apropa', String(n.zoom));
    if (n.theme === 'clar') q.set('tema', 'clar');
    const s = q.toString();
    return `/widget${s ? `?${s}` : ''}#radar`;
  };
  const chip = (label: string, current: boolean, to: Partial<RadarChoice>) => (
    <li key={label}><Link href={href(to)} aria-current={current ? 'true' : undefined}>{label}</Link></li>
  );

  return (
    <Section id="radar" title={t('El radar, a la vostra web', 'El radar, en su web')}>
      <div className="card prose">
        <p>
          {t(
            'L’última imatge del radar, que es renova sola cada cinc minuts. Qui la premi obre el radar de TempsCat, amb el recorregut de les dues últimes hores i la previsió de les dues següents.',
            'La última imagen del radar, que se renueva sola cada cinco minutos. Quien la pulse abre el radar de TempsCat, con el recorrido de las dos últimas horas y la previsión de las dos siguientes.',
          )}
        </p>
      </div>
      <div className="widget-builder">
        <div className="wb-options">
          <fieldset>
            <legend>{t('Què ensenya', 'Qué enseña')}</legend>
            <ul className="chips">
              {chip(t('Catalunya sencera', 'Toda Cataluña'), !local, { zone: 'catalunya' })}
              {loc.lat != null && chip(t(`Centrat a ${name}`, `Centrado en ${name}`), local, { zone: 'lloc' })}
            </ul>
            {!picked && <p className="wb-note">{t('Per centrar-lo al vostre poble, busqueu-lo a dalt.', 'Para centrarlo en su pueblo, búsquelo arriba.')}</p>}
          </fieldset>
          {local && (
            <fieldset>
              <legend>{t('Com d’a prop', 'Cómo de cerca')}</legend>
              <ul className="chips">
                {chip(t('La zona', 'La zona'), choice.zoom === 2, { zoom: 2 })}
                {chip(t('La comarca', 'La comarca'), choice.zoom === 3, { zoom: 3 })}
                {chip(t('Més a prop', 'Más cerca'), choice.zoom === 4, { zoom: 4 })}
              </ul>
            </fieldset>
          )}
          <fieldset>
            <legend>{t('Aspecte', 'Aspecto')}</legend>
            <ul className="chips">
              {chip(t('Fosc', 'Oscuro'), choice.theme === 'fosc', { theme: 'fosc' })}
              {chip(t('Clar', 'Claro'), choice.theme === 'clar', { theme: 'clar' })}
            </ul>
          </fieldset>
        </div>
        <div className="wb-preview">
          <div className="wb-stage">
            <iframe src={src} title={title} loading="lazy" style={{ border: 0, width: 360, maxWidth: '100%', aspectRatio: '1', borderRadius: 12 }} />
            <p className="wb-link"><a href={radarHref}>{linkText}</a></p>
          </div>
          <div className="wb-code">
            <div className="wb-code-head"><span>{t('El codi per a la vostra web', 'El código para su web')}</span></div>
            <textarea readOnly rows={4} value={code} aria-label={t('Codi per copiar', 'Código para copiar')} />
            <p>
              {t(
                'Dues línies: el requadre i l’enllaç al radar. No porta cookies ni scripts a la vostra pàgina.',
                'Dos líneas: el recuadro y el enlace al radar. No lleva cookies ni scripts en su página.',
              )}
            </p>
          </div>
        </div>
      </div>
    </Section>
  );
}
