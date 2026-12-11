import { num } from '@/lib/format';
import { tr, type Lang } from '@/lib/lang';
import { temperatureColor, temperatureInk } from '@/lib/scales';
import type { TemperatureMap as MapData } from '@/lib/map';

/**
 * El mapa de temperatures de Catalunya, sense una línia de JavaScript.
 *
 * Es un SVG del servidor: 43 `path` amb el seu `fill`, i prou. La geometria ja
 * ve projectada i simplificada del build; aquí només s'hi posa color.
 *
 * ## Es navega, i per això cada comarca és un enllaç
 *
 * Un mapa que no es pot clicar és una il·lustració. Embolcallant cada `path`
 * amb un `<a>` **d'SVG** es fa navegable sense cap script, i el teclat hi
 * arriba en l'ordre del document. Amb el ratolí, el `<title>` de dins fa de
 * tooltip.
 *
 * `<a>` i no `next/link`: el `Link` és un component de client i, amb 43
 * comarques, engegaria 43 precàrregues en obrir la pàgina. Aquí no cal — un
 * `<a>` navega igual i no porta res.
 *
 * ## El `<title>` va d'una peça
 *
 * React només omple un `<title>` si el seu únic fill és una cadena. Amb dos o
 * tres hi escriu `<title></title>` buit al servidor i el text al client, i
 * això és una discrepància d'hidratació que fa que React llenci l'arbre servit
 * i el torni a fer al navegador. Va passar amb la rosa dels vents i no dona cap
 * error visible.
 *
 * ## Les que no tenen dada no es pinten
 *
 * Es queden amb la trama de ratlles del `<defs>`. Un gris pla es llegiria com
 * «fa fred aquí», i el que passa és que no ho sabem.
 */
/**
 * Dues mides, perquè no és el mateix el mapa que la miniatura.
 *
 * A `/mapa` el dibuix és el contingut i ocupa l'ample: hi caben les xifres i,
 * on hi ha lloc, el nom de la comarca. A la fitxa d'una comarca el mapa serveix
 * per situar-se i ocupa un pam: allà només hi surt la xifra de la comarca
 * marcada, perquè el nom a aquella mida no es llegiria.
 */
export function TemperatureMap({
  data, highlight, variant = 'full', lang = 'ca',
}: { data: MapData; highlight?: string; variant?: 'full' | 'compact'; lang?: Lang }) {
  const { width, height, comarques } = data;
  const compact = variant === 'compact';

  /*
   * Quins noms es dibuixen ho decideix el build, no aquesta pàgina.
   *
   * És un problema de col·locació —que dos rètols no es trepitgin— i es resol
   * un cop a `scripts/10-map-geometry.ts` amb la geometria a la mà, no a cada
   * renderitzat amb una regla aproximada.
   */
  const NAME_SIZE = 15;

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={
          data.min != null && data.max != null
            ? tr(lang,
              `Mapa de Catalunya per comarques: de ${num(data.min, 1)} a ${num(data.max, 1)} graus`,
              `Mapa de Cataluña por comarcas: de ${num(data.min, 1)} a ${num(data.max, 1)} grados`)
            : tr(lang, 'Mapa de Catalunya per comarques, sense dades', 'Mapa de Cataluña por comarcas, sin datos')
        }
        className="block h-auto w-full"
      >
        <defs>
          {/* Trama per a les comarques sense observació suficient. */}
          <pattern id="sensedada" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="var(--surface-2)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--line)" strokeWidth="1.5" />
          </pattern>
        </defs>

        {comarques.map((c) => {
          const t = c.temperature;
          const on = highlight === c.code;
          const tip = lang === 'es'
            ? (t != null
              ? `${c.name}: ${num(t, 1)} °C · mediana de ${c.observed} municipios`
              : `${c.name}: sin observación suficiente`)
            : t != null
              ? `${c.name}: ${num(t, 1)} °C · mediana de ${c.observed} municipis`
              : `${c.name}: sense observació suficient`;

          return (
            <a key={c.code} href={c.path}>
              <path
                d={c.d}
                fill={t != null ? temperatureColor(t) : 'url(#sensedada)'}
                stroke={on ? 'var(--ink)' : 'var(--surface)'}
                strokeWidth={on ? 4 : 1.5}
                strokeLinejoin="round"
              >
                <title>{tip}</title>
              </path>
            </a>
          );
        })}

        {/* Les etiquetes van al final: han de quedar per damunt de tots els traços. */}
        {comarques.map((c) => {
          if (c.temperature == null) return null;
          const on = highlight === c.code;
          // A la miniatura, només la comarca marcada porta etiqueta.
          if (compact && !on) return null;
          /*
           * A la miniatura no hi va cap nom. A 340 px d'ample, el cos 15 del
           * viewBox surt a cinc píxels: no es llegeix i només embruta. Qui és
           * la comarca marcada ho diu el títol de la pàgina.
           */
          const named = !compact && c.showName;
          const ink = temperatureInk(c.temperature);
          // A una variable: dins del `map` de les línies, TypeScript ja no
          // recorda que `c.nameAt` s'ha comprovat.
          const at = c.nameAt;

          return (
            <g key={`t${c.code}`} style={{ pointerEvents: 'none' }}>
              <text
                x={c.label[0]}
                /*
                 * Amunt quan porta nom, i és el que el build dóna per fet.
                 *
                 * La capsa que reserva per a la xifra va de −22 a +4 respecte
                 * del punt, que és exactament el que ocupa un cos 26 centrat a
                 * −9. Dibuixant-la a zero, la xifra baixa fins a +13 i es
                 * menja el seu propi nom —mesurat: quaranta encavalcaments—
                 * sense que la col·locació del build s'assabenti de res.
                 */
                y={c.label[1] - (named ? 9 : 0)}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={on ? 30 : 26}
                fontWeight={on ? 700 : 500}
                fill={ink}
              >
                {num(c.temperature, 0)}°
              </text>
              {named && at && (
                <>
                  {/*
                    La línia que lliga el rètol amb el seu territori.

                    Només per a les cinc que no hi caben de cap manera —la
                    franja costanera de l'àrea metropolitana té zero unitats
                    d'amplada lliure— i abans no en portaven cap: eren les
                    úniques del mapa que no es podien identificar, i són on viu
                    més gent. El punt de sortida marca de quina comarca és.
                  */}
                  {c.leader && (
                    <>
                      <line
                        x1={c.label[0]} y1={c.label[1] + 6}
                        x2={at[0]} y2={at[1] - 6}
                        stroke={ink} strokeWidth={1} opacity={0.5}
                      />
                      <circle cx={c.label[0]} cy={c.label[1] + 6} r={2} fill={ink} opacity={0.6} />
                    </>
                  )}
                  {(c.nameLines ?? [c.name]).map((line, i, all) => (
                    <text
                      key={line}
                      x={at[0]}
                      /* Centrades sobre el punt: amb dues línies, la primera
                         puja i la segona baixa. */
                      y={at[1] + (i - (all.length - 1) / 2) * NAME_SIZE}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={NAME_SIZE}
                      fontWeight={on ? 600 : 400}
                      fill={ink}
                      opacity={0.82}
                    >
                      {line}
                    </text>
                  ))}
                </>
              )}
            </g>
          );
        })}
      </svg>

      {!compact && lang === 'es' && (
      <figcaption className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
        Cada comarca lleva la <strong className="font-medium text-[var(--ink-2)]">mediana
        de sus municipios</strong>, cada uno con el modelo corregido con las
        estaciones de alrededor.
        {data.withData < comarques.length && <> {data.withData} de {comarques.length} tienen
        suficiente; las rayadas, no.</>}
      </figcaption>
      )}
      {!compact && lang !== 'es' && (
      <figcaption className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
        Cada comarca porta la <strong className="font-medium text-[var(--ink-2)]">mediana
        dels seus municipis</strong>, cadascun amb el model corregit amb les
        estacions del voltant.
        {data.withData < comarques.length && <> {data.withData} de {comarques.length} en
        tenen prou; les ratllades, no.</>}
      </figcaption>
      )}
    </figure>
  );
}

/**
 * La franja de color, amb el tram d'avui marcat a sobre.
 *
 * ## Per què l'escala és absoluta i no s'ajusta al dia
 *
 * Estirar els colors fins als extrems d'avui faria un mapa molt més vistós i
 * seria una trampa: una comarca sortiria vermella amb 31 graus al matí i blava
 * amb 33 a la tarda, perquè el que hauria canviat és l'escala i no el temps.
 * Aquí el taronja vol dir sempre el mateix.
 *
 * El preu és que un dia d'agost el mapa es veu gairebé d'un sol color. **Això
 * no és un defecte del mapa: és el que passa a fora.** Marcant el tram del dia
 * damunt de la franja, aquella planor passa a ser la informació — es veu d'un
 * cop que tot el país cap en cinc graus.
 */
export function TemperatureLegend({
  from = -5, to = 40, span, lang = 'ca',
}: { from?: number; to?: number; span?: { min: number; max: number }; lang?: Lang }) {
  const steps = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const pct = (t: number) => ((Math.max(from, Math.min(to, t)) - from) / (to - from)) * 100;

  return (
    <div className="mt-4">
      {span && (
        /* El rètol a dalt i la ratlla a sota, just damunt de l'escala. Anaven a
           la mateixa alçada i la ratlla passava pel mig del text: es llegia
           «avui, tot Catalunya» ratllat, com una cosa descartada. */
        <div className="relative mb-1 h-6">
          <span
            className="absolute bottom-0.5 border-t-2 border-[var(--ink-2)]"
            style={{ left: `${pct(span.min)}%`, width: `${Math.max(1, pct(span.max) - pct(span.min))}%` }}
          />
          <span
            className="absolute top-0 -translate-x-1/2 whitespace-nowrap text-[11px] leading-none text-[var(--ink-2)]"
            style={{ left: `${(pct(span.min) + pct(span.max)) / 2}%` }}
          >
            {tr(lang, 'avui, tot Catalunya', 'hoy, toda Cataluña')}
          </span>
        </div>
      )}
      <div className="flex h-3 overflow-hidden rounded-full">
        {steps.map((t) => (
          <span key={t} className="flex-1" style={{ background: temperatureColor(t) }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-[var(--muted)]">
        {[from, 0, 15, 25, to].map((t) => <span key={t}>{t} °C</span>)}
      </div>
    </div>
  );
}
