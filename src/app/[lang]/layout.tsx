import type { Metadata, Viewport } from 'next';
import Link from '@/components/Link';
import { Inter } from 'next/font/google';
import { Logo } from '@/components/Logo';
import { absolute, alternatesFor, ES_PUBLIC, IS_PRODUCTION, siteUrl } from '@/lib/site';
import { primary, sections } from '@/lib/nav';
import { getLang } from '@/lib/i18n';
import { LOCALE, OG_LOCALE, tr } from '@/lib/lang';
import { SiteSearch } from '@/components/SiteSearch';
import { MenuClose } from '@/components/MenuClose';
import './globals.css';
import { JsonLd, graph } from '@/components/JsonLd';

/*
 * Inter, i servida pel mateix web.
 *
 * `globals.css` ja demanava «Inter Tight» des del principi, però no es carregava
 * enlloc i el navegador queia a la del sistema: Segoe UI a Windows, San
 * Francisco al Mac. Amb `next/font` el fitxer es baixa al build i surt del
 * nostre domini: cap petició a Google i cap salt de text en carregar.
 */
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

/**
 * El color de la barra del navegador al mòbil, i el de l'app afegida a la
 * pantalla d'inici: `--paper` en hex, el mateix que porta `manifest.ts`.
 */
/*
 * `colorScheme: 'dark'` no és decoració: diu al navegador que el web ja és fosc.
 *
 * Sense això, Chrome a l'Android amb el tema fosc i «enfosquir els llocs web»
 * activat —en molts telèfons ho porta de sèrie— enfosqueix la pàgina pel seu
 * compte. Tot el que ja és fosc es veu igual, i el que és clar —els colors de
 * temperatura del mapa de la portada, la cartografia de l'ICGC del radar— queda
 * apagat fins a desaparèixer damunt del fons blau. Es va veure el 9 d'octubre
 * de 2026: en un mòbil sortia el mapa i en un altre no, amb el mateix web.
 */
export const viewport: Viewport = { themeColor: '#0e1e35', colorScheme: 'dark' };

/*
 * Els dos idiomes es fan amb el mateix arbre: `ca` i `es` són els únics valors
 * que `next.config.ts` hi posa (vegeu `src/lib/lang.ts`).
 */
export function generateStaticParams() {
  return [{ lang: 'ca' }, { lang: 'es' }];
}

export async function generateMetadata(): Promise<Metadata> {
  const lang = await getLang();
  return {
  /*
   * Cada idioma té el seu domini, i les canòniques relatives (`'/radar'`) s'hi
   * resolen: la versió castellana d'una pàgina declara la seva, no la catalana.
   */
  metadataBase: new URL(siteUrl(lang)),
  title: {
    default: tr(lang, 'El temps a Catalunya · TempsCat', 'El tiempo en Cataluña · TempsCat'),
    template: '%s',
  },
  description: tr(lang,
    'El temps a cada poble de Catalunya: la temperatura d’ara, del model corregit amb les estacions de la XEMA, i la predicció hora a hora i a catorze dies.',
    'El tiempo en cada pueblo de Cataluña: la temperatura actual, del modelo corregido con las estaciones de la XEMA, y la predicción hora a hora y a catorce días.'),
  alternates: alternatesFor('/'),
  openGraph: { locale: OG_LOCALE[lang], type: 'website', siteName: 'TempsCat' },
  // La imatge gran en compartir: la fan els `opengraph-image.tsx` (vegeu `src/lib/og.tsx`).
  twitter: { card: 'summary_large_image' },
  /*
   * Un preview no se indexa. Vercel da una URL nueva a cada despliegue de
   * prueba, y sin esto acabarías con cuarenta copias del sitio compitiendo
   * entre ellas y con la de verdad.
   */
  robots: IS_PRODUCTION && (lang === 'ca' || ES_PUBLIC)
    ? { index: true, follow: true }
    : { index: false, follow: false, nocache: true },
  };
}

/** D'on surt cada dada: qui, i què, en els dos idiomes. La CC-BY l'exigeix. */
const SOURCES: Array<[string, string, string]> = [
  ['Meteocat (XEMA)', 'observació de la xarxa de 189 estacions automàtiques, via dades obertes de la Generalitat',
    'observación de la red de 189 estaciones automáticas, vía datos abiertos de la Generalitat'],
  ['Open-Meteo', 'predicció multimodel, CC-BY 4.0', 'predicción multimodelo, CC-BY 4.0'],
  ['AEMET', 'avisos oficials en format CAP', 'avisos oficiales en formato CAP'],
  ['Agència Catalana de l’Aigua', 'embassaments, cabals i sequera', 'embalses, caudales y sequía'],
  ['CAMS Europa · XVPCA', 'qualitat de l’aire', 'calidad del aire'],
  ['EUMETNET OPERA', 'radar europeu', 'radar europeo'],
  ['RainViewer', 'tessel·les de radar', 'teselas de radar'],
  ['Protecció Civil', 'banderes de platja, que posen els socorristes', 'banderas de playa, que ponen los socorristas'],
  ['ICGC', 'límits administratius i topònims', 'límites administrativos y topónimos'],
  ['Meteocons', 'de Bas Milius, icones del temps, llicència MIT', 'de Bas Milius, iconos del tiempo, licencia MIT'],
];

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  const t = (ca: string, es: string) => tr(lang, ca, es);
  return (
    <html lang={LOCALE[lang]} className={inter.variable}>
      <body className="min-h-screen flex flex-col">
        {/*
          * Qui és aquest lloc i com s'hi busca, un cop i per a tot el web.
          *
          * Va a l'esquelet i no a la portada perquè un buscador pot entrar per
          * qualsevol de les 4.293 pàgines i sortir-ne sense passar per l'arrel:
          * declarant-ho només a la portada, la immensa majoria de les visites
          * d'un robot no ho veurien mai.
          *
          * El `SearchAction` apunta a `/cerca`, que és un `<form method="get">`
          * de veritat — o sigui que l'adreça que es promet aquí funciona tal
          * qual, sense JavaScript, i no és una declaració d'intencions.
          */}
        <JsonLd data={graph(
          {
            '@type': 'WebSite',
            name: 'TempsCat',
            alternateName: t('El temps a Catalunya', 'El tiempo en Cataluña'),
            url: absolute('/', lang),
            inLanguage: LOCALE[lang],
            potentialAction: {
              '@type': 'SearchAction',
              target: {
                '@type': 'EntryPoint',
                urlTemplate: absolute('/cerca?q={search_term_string}', lang),
              },
              'query-input': 'required name=search_term_string',
            },
          },
        )} />
        {/*
          * La capçalera porta cinc enllaços, no quinze.
          *
          * Abans n'hi havia quinze en una barra que es desbordava i
          * s'arrossegava en horitzontal. Això no és navegació: és un calaix on
          * les coses desapareixen. Els cinc que queden són els que es
          * consulten cada dia; la resta viu al peu, agrupada, i a la portada.
          *
          * No porta fons: va damunt del cel de la pàgina, i a les fitxes, damunt
          * del cel del lloc (ver `body:has([data-hero])` a `globals.css`).
          */}
        {/* Per a qui navega amb el teclat: sense això, cada pàgina demana
            passar pel logo, el cercador i el menú abans d'arribar al contingut. */}
        <a
          href="#contingut"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-[var(--ink)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[var(--paper)]"
        >
          {t('Salta al contingut', 'Saltar al contenido')}
        </a>
        <header className="site-top">
          {/* `relative`: al mòbil, els suggeriments del cercador es col·loquen contra aquesta fila. */}
          <div className="relative mx-auto flex h-16 max-w-[70rem] items-center gap-x-6 px-5">
            <Link href="/" prefetch={false} aria-label={t('TempsCat, a la portada', 'TempsCat, a la portada')} className="shrink-0 no-underline">
              <Logo id="top" />
            </Link>

            {/*
              Els enllaços, **només quan hi caben**. Al mòbil viuen dins del
              desplegable i la fila té tres peces: la marca, el cercador i el
              menú.
            */}
            <nav aria-label={t('Principal', 'Principal')} className="site-nav hidden md:flex">
              {primary(lang).map((l) => (
                <Link key={l.href} href={l.href}>{l.label}</Link>
              ))}
            </nav>

            {/*
              * El cercador va a la capçalera, i per tant a totes les pàgines.
              *
              * És un component de client, i el cost es va mesurar abans de
              * posar-lo —el perquè és a `SiteSearch.tsx`—. Sense JavaScript
              * continua sent un formulari: Enter obre `/cerca?q=…`.
              */}
            <SiteSearch lang={lang} />

            {/*
              El menú és un `<details>` i l'obre el navegador. Només al mòbil, on
              els enllaços no hi caben. `MenuClose` el tanca en clicar un enllaç:
              la navegació no recarrega la capçalera i, sense ell, es quedava
              obert damunt de la pàgina nova.
            */}
            <details className="menu relative shrink-0 md:hidden">
              <MenuClose />
              <summary
                aria-label={t('Menú', 'Menú')}
                className="flex size-10 cursor-pointer items-center justify-center rounded-full text-[var(--ink)]"
              >
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </summary>
              <nav aria-label={t('Seccions', 'Secciones')} className="menu-panel">
                <ul className="m-0 list-none p-0">
                  {primary(lang).map((l) => (
                    <li key={l.href}><Link href={l.href}>{l.label}</Link></li>
                  ))}
                </ul>
              </nav>
            </details>
          </div>
        </header>

        <main id="contingut" tabIndex={-1} className="mx-auto w-full flex-1 px-5 py-8 outline-none">{children}</main>

        <footer className="site-foot">
          <div className="mx-auto max-w-[70rem] px-5 py-12">
            <div className="grid gap-10 lg:grid-cols-[1.4fr_3fr]">
              <div>
                <Link href="/" prefetch={false} aria-label={t('TempsCat, a la portada', 'TempsCat, a la portada')} className="no-underline">
                  <Logo id="foot" />
                </Link>
                <p className="mt-3 max-w-xs text-sm leading-relaxed text-[var(--muted)]">
                  {t('El temps de cada poble de Catalunya, amb la seva altitud i l’estació que el mesura.',
                    'El tiempo de cada pueblo de Cataluña, con su altitud y la estación que lo mide.')}
                </p>
              </div>
              {/* El mapa del lloc sencer: aquí hi ha les pàgines que no caben a dalt. */}
              <nav aria-label={t('Mapa del lloc', 'Mapa del sitio')} className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
                {sections(lang).map((g) => (
                  <div key={g.title}>
                    <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                      {g.title}
                    </h2>
                    <ul className="space-y-1.5">
                      {g.links.map((l) => (
                        <li key={l.href}>
                          <Link href={l.href} className="text-sm text-[var(--ink-2)] no-underline hover:text-[var(--ink)]">
                            {l.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </nav>
            </div>

            {/*
              * L'atribució no és un formalisme: la CC-BY l'exigeix, i dir d'on
              * ve cada número és la millor decisió de producte del lloc.
              */}
            <div className="mt-10 border-t border-[var(--line-soft)] pt-6 text-sm text-[var(--muted)]">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide">{t('D’on surten les dades', 'De dónde salen los datos')}</h2>
              <ul className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
                {SOURCES.map(([who, ca, es]) => (
                  <li key={who}>
                    <strong className="font-medium text-[var(--ink-2)]">{who}</strong> — {t(ca, es)}
                  </li>
                ))}
              </ul>

              <p className="mt-6 max-w-2xl text-xs leading-relaxed">
                {t('Cada pàgina diu de quina estació surt el seu número, a quina distància és i a quina hora es va prendre la lectura.',
                  'Cada página dice de qué estación sale su número, a qué distancia está y a qué hora se tomó la lectura.')}{' '}
                <Link href="/dades" className="text-[var(--ink-2)] no-underline hover:underline">
                  {t('Tot es pot llegir en JSON i en CSV', 'Todo se puede leer en JSON y en CSV')}
                </Link>
                {t('. La predicció és orientativa: per a decisions de seguretat, consulteu el Meteocat i Protecció Civil.',
                  '. La predicción es orientativa: para decisiones de seguridad, consulte el Meteocat y Protecció Civil.')}
              </p>

              <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                <Link href="/avis-legal" className="text-[var(--ink-2)] no-underline hover:underline">{t('Avís legal', 'Aviso legal')}</Link>
                <Link href="/privacitat" className="text-[var(--ink-2)] no-underline hover:underline">{t('Privadesa i galetes', 'Privacidad y cookies')}</Link>
                {/*
                  * L'altre idioma, a la mateixa pàgina: ho resol `app/idioma/route.ts` amb el `Referer`.
                  * És un `<a>` i no un `<Link>` perquè no és una pàgina sinó una redirecció a l'altre
                  * domini; el lint s'hi confon perquè `/idioma` encaixa amb `[lang]`.
                  */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a href="/idioma" hrefLang={lang === 'ca' ? 'es' : 'ca'} lang={lang === 'ca' ? 'es' : 'ca'} rel="nofollow"
                  className="text-[var(--ink-2)] no-underline hover:underline">
                  {lang === 'ca' ? 'En castellano' : 'En català'}
                </a>
              </p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
