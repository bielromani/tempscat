# Meteo Catalunya — notas para trabajar en este repositorio

> **Si acabas de entrar en el proyecto, lee primero
> [`docs/12-estado-y-continuacion.md`](docs/12-estado-y-continuacion.md).**
> Tiene el estado exacto, lo que falta y —lo que más tiempo ahorra— las trampas ya descubiertas
> de cada fuente. Casi ninguna da error: dan datos plausibles y equivocados.
>
> Los siguientes pasos, en orden y con la decisión técnica tomada, están en
> [`docs/13-full-de-ruta.md`](docs/13-full-de-ruta.md).

Plataforma meteorológica de Catalunya con cobertura hasta el núcleo de población.
Diseño completo en [`docs/`](docs/); la tesis está en
[`docs/00-resumen-ejecutivo.md`](docs/00-resumen-ejecutivo.md).

## Estructura

| Ruta | Qué es |
|---|---|
| `scripts/` | Pipeline de datos. Node ejecuta el TypeScript directamente, sin build |
| `scripts/workers/` | Ingesta periódica: observación, predicción, avisos |
| `src/lib/` | Frontera entre datos y aplicación |
| `src/lib/narrative.ts` | Del dato a la frase: el titular, las franjas del día, las preguntas |
| `data/cache/radar/` | Teselas de radar ya descargadas. Las sirve una route handler |
| `data/cache/cameres/` | Fotogramas de las cámaras de FGC, ya reescalados. Igual: los sirve una route handler |
| `src/lib/mountain.ts` | Las seis estaciones de esquí: qué hay abierto, cuánta nieve y la temperatura a cota |
| `src/lib/routes.ts` | Los 901 itinerarios señalizados. **ODbL, no CC-BY: fuera del API** |
| `data/build/barris.json` | Els barris de les ciutats grans: amb fitxa o sense, i el contorn dels que en tenen. **Se versiona** |
| `data/build/cims.json` | Los 135 cimas, de Wikidata (CC0). **Se versiona** |
| `data/build/routes.json` | Índice de los 901: nombre, código, km, cotas, comarcas. **Se versiona** |
| `data/build/routes/<slug>.json` | Trazado y perfil de alturas de uno. Solo lo lee su ficha |
| `data/cache/base/` | Teselas del mapa base del ICGC, ya en WebP. Las sirve una route handler |
| `data/cache/wind/` | El viento previsto de las doce horas siguientes, una rejilla u/v por hora en PNG. Lo mueve el mapa de `/radar` |
| `data/cache/field/` | Solo `voltant.json`: la predicción de viento de 129 puntos de fuera de Catalunya, que lee únicamente el worker del viento. El campo de lluvia que daba nombre a la carpeta **ya no se hace**: ver «El futuro del radar» |
| `src/app/` | Rutas Next.js |
| `data/build/` | Territorio construido. **Se versiona** |
| `data/build/geo/comarques-map.json` | El mapa, ya proyectado y simplificado en el build. Ver `scripts/10-map-geometry.ts` |
| `src/lib/cache-store.ts` | **La frontera de lectura.** Disco en local, almacén de objetos en producción |
| `data/cache/forecast/` | La predicción, un fichero por comarca. Nunca un monolito: ver `shards.ts` |
| `data/cache/history/`, `data/cache/air/` | Lo mismo, por estación y por celda. Una ficha no se baja el país |
| `data/cache/climate/` | La serie **mensual completa** de cada estación. Solo la lee `/estacions/<codi>` |
| `data/raw/`, `data/cache/` | Descargas y datos vivos. No se versionan |
| `db/migrations/` | Esquema PostgreSQL, sin aplicar todavía |

## Restricciones de TypeScript en los scripts

Node 24 ejecuta `.ts` **borrando los tipos, sin transformarlos**. Todo lo que genere código en
tiempo de ejecución falla al arrancar:

- ❌ Propiedades de parámetro: `constructor(private readonly x: T)`
- ❌ `enum` (usa `as const` o uniones de literales)
- ❌ `namespace`, decoradores
- ✅ Todo lo demás, incluidos genéricos y `satisfies`

Los imports relativos **necesitan la extensión `.ts` explícita**. Por eso `scripts/` tiene su
propio `tsconfig.json` y la raíz lo excluye.

La raíz ahora lleva `allowImportingTsExtensions`, así que un fichero de `src/lib/` **puede** usar
la extensión y quedar ejecutable por Node. Lo hacen dos: `narrative.ts`, para que
`scripts/test-narrative.ts` lo pueda cargar, y `forecast-merge.ts`, porque el worker necesita el
mismo cálculo que la página. El resto de la aplicación sigue con el alias `@/` y sin extensión.
Si añades otro, la condición es la misma: que toda su cadena de imports acabe en ficheros que no
importan nada.

Comprueba ambos proyectos con `npm run typecheck`.

## Código compartido entre scripts y aplicación

Hay ficheros que importan los dos lados: los scripts los cargan con extensión `.ts` y la
aplicación con el alias `@/`. La condición para añadir uno es que **no importe nada**.

La lista exacta la da `grep -rho "src/lib/[a-z-]*\.ts" scripts/ | sort -u`, y conviene sacarla de
ahí en vez de contar los de la tabla: la tabla lleva los que hay que entender antes de tocar
nada, no es un inventario, y un número escrito aquí se queda viejo a la primera.

`forecast-merge.ts` sí importa —y es la excepción que ya describe la sección de
arriba: importa con extensión `.ts` y **toda su cadena acaba en ficheros que no importan nada**.
Está así porque duplicarlo sería tener dos predicciones distintas para el mismo sitio según
quién hiciera la cuenta. Fuera de ese caso, duplica antes que romper uno de los dos lados.

| Fichero | Qué comparte |
|---|---|
| `src/lib/variables.ts` | La tabla Rosetta: códigos XEMA ↔ nombres de Open-Meteo ↔ AEMET |
| `src/lib/air-variables.ts` | Variables de calidad del aire, bandas del AQI europeo, umbrales de polen |
| `src/lib/air-grid.ts` | La celda de 0,1° que es la unidad de consulta del aire |
| `src/lib/mercator.ts` | Proyección de las teselas del radar y de los polígonos que van encima |
| `src/lib/format.ts` | Fechas, horas, números y contracciones del catalán |
| `src/lib/forecast-types.ts` | Las formas de la observación y de la predicción, sin `node:fs` detrás |
| `src/lib/shards.ts` | Dónde vive cada trozo de cada dato, y por qué está partido |
| `src/lib/forecast-merge.ts` | De los modelos a una serie, y de la serie al resumen por días |
| `src/lib/search-match.ts` | Cómo se parece lo que se escribe en el buscador al nombre de un sitio |
| `src/lib/climate-math.ts` | Qué es un mes comparable, qué es un año entero y cómo se saca una tendencia |
| `src/lib/webmap.ts` | La ventana, los zooms y la dirección del worker del mapa que se mueve |
| `src/lib/warning-stack.ts` | Quin avís mana, quin acompanya i quin no diu res de nou |
| `src/lib/warning-zones.ts` | On viu el contorn de les 21 zones de Meteoalerta, i per què va a part |
| `src/lib/sky.ts` | De la nuvolositat, l'hora i la lluna a les capes del cel del titular |
| `src/lib/recent-rain.ts` | La pluja d'avui i d'ahir, que la sèrie diària encara no té, i la ratxa seca |
| `src/lib/temperature-check.ts` | Quina temperatura desmenteixen les veïnes de la mateixa cota |
| `src/lib/now-temperature.ts` | La temperatura d'ara: el model corregit amb l'error que fa a les estacions |
| `src/lib/s3-sign.ts` | La firma v4 d'R2. La fan servir els workers i l'API dels avisos al mòbil |
| `src/lib/push-store.ts` | On es desen les subscripcions dels avisos al mòbil, en un cubell **privat** |
| `src/lib/push-alerts.ts` | Quin avís va al mòbil de qui i quan: taronja amunt, silenci de nit, un per episodi |
| `src/lib/warning-when.ts` | Quan val un avís, en una línia: la targeta i la notificació ho diuen igual |
| `src/lib/air-correction.ts` | El NO₂ de CAMS corregit al punt amb les estacions de la XVPCA del voltant |
| `src/lib/radar-now.ts` | Si el radar d'ara contradiu el cel que el model posa a l'hora en curs |
| `src/lib/nowcast.ts` | El moviment de la pluja al radar i la previsió de dues hores |
| `src/lib/radar-grid.ts` | La graella del radar, l'atles i com es codifica cada byte |
| `src/lib/clutter.ts` | Quins ecos del radar no són pluja: parcs eòlics i altres punts fixos |
| `src/lib/civil-plans.ts` | Quins plans de Protecció Civil diuen alguna cosa del temps, i quins van a la fitxa |
| `src/lib/daily-bias.ts` | La màxima i la mínima previstes, corregides amb l'error del model a les estacions |
| `src/lib/radar-widget.ts` | El widget del radar: un HTML fix al magatzem que el worker puja i `/widget` enllaça |

## Dónde viven los datos vivos

En local, en `data/cache/`, y no hay más que decir. En producción **no hay
disco**: una función de Vercel arranca con el código del despliegue y nada más.

El almacén es **Cloudflare R2**, y la razón es una sola: **no factura la salida
de datos**. Este sitio existe para servir datos públicos —su trabajo es
justamente la salida— y con el almacén de Vercel un solo rastreo del sitemap
consumía más de un mes de cuota. Lo consumió, el 1 de septiembre de 2026, y
dejó el sitio a medias durante horas.

Así que hay dos mitades y conviene no confundirlas:

| | Quién | Variables |
|---|---|---|
| **Escribir** | los workers, con `publish()` al final | `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` |
| **Leer** | la aplicación, en `cache-store.ts` | `DATA_BASE_URL` |

Sin esas variables todo funciona contra el disco, que es lo que pasa mientras
desarrollas. Con la mitad de escritura **a medias**, en cambio, se lanza: no
publicar es un estado normal, creer que publicas no lo es.

No hay SDK. La firma v4 son cuarenta líneas de `node:crypto` en
`scripts/lib/s3.ts`, y ahí está escrito por qué no vale la pena traerse veinte
megas de dependencia para construir una cabecera.

Cuatro cosas más que no son evidentes:

- **Una página descarga bytes en proporción a lo que enseña.** No a lo que
  existe. Es la regla que faltó al principio y salió cara: una ficha de
  municipio pedía 4.965 kB —el histórico de las 189 estaciones para usar una,
  las 372 celdas de aire para usar una— y el primer rastreo del sitemap se
  comió los 10 GB mensuales del almacén. El cómo y el porqué de cada partición
  están en `src/lib/shards.ts`; si añades una fuente, esa es la pregunta que
  hay que hacerse antes de escribirla.
- **Leer es asíncrono.** `currentFor`, `forecastFor`, `seaNear`… todos devuelven
  promesas. Si añades un lector nuevo, que salga de `cache-store.ts`.
- **No se usa la caché de `fetch` de Next.** Su límite por entrada son 2 MB y el
  trozo de predicción más grande ocupa 2,03: la entrada no se guardaría, se
  volvería a pedir en cada petición y nadie vería un error.
- **Si el almacén falla se sirve la copia anterior.** Un corte de red no puede
  dejar la web en blanco; un dato de hace veinte minutos con su hora bien puesta
  sigue siendo un dato.

## La ingesta automática

Los workers corren en GitHub Actions, en `.github/workflows/`. El reparto y el
porqué de cada hora están en `prediccio.yml`, que es el único que gasta cuota de
verdad: **A dos veces al día, B y C una** — 8.257 unidades diarias, el 83 % del
techo mensual.

**Pero el reloj de los tres de alta frecuencia no es de GitHub.** Su
planificador no cumple: declaraban cada 10, 15 y 30 minutos y corrían cada tres
horas largas, los tres a la vez. Los dispara un cron de Cloudflare que solo
llama a `workflow_dispatch` —`cloudflare/scheduler/worker.js`, donde está la
medición y el porqué—. La ingesta sigue en Actions: en Cloudflare no cabe, con
10 ms de CPU y 50 subpeticiones por invocación.

Las `schedule` de GitHub se quedan puestas, degradadas a una por hora: son la
red de seguridad si el reloj se para.

Dos cosas que no son evidentes y que cuestan caro descubrir:

- **El contador de cuota vive en el almacén, no en el disco.** Cada ejecución
  arranca con un contenedor limpio, así que sin `syncQuota()` el guardián creería
  cada vez que no se ha gastado nada. El síntoma no sería un error: sería un
  `429` a media tarde y media Catalunya sin predicción hasta el día siguiente.
- **El worker de predicción publica el contador después de cada lote**, no solo
  al final. Dura cuarenta minutos; si lo matan a la mitad, el gasto ya está hecho
  en Open-Meteo y sin `publishQuota()` no constaría en ninguna parte.

## Comandos

```bash
npm run data:all        # construye el territorio desde cero (~35 min)
npm run data:validate   # criterios de aceptación de la fase 0
npm run data:base       # teselas del mapa base: el país del zoom 6 al 11, y los itinerarios
npm run data:cims        # els cims de Wikidata, amb el lloc que en fa la predicció · després de `data:routes`
npm run data:web-geo    # comarcas y municipios simplificados en grados, para MapLibre
npm run data:barris     # barrios de las ciudades grandes con su altitud (BCN y OSM); después, `data:build`
npm run typecheck       # aplicación y scripts
npm run build           # `prebuild` copia antes el worker de MapLibre a public/
```

Workers:

```bash
npm run worker:xema       # observació, cada 10 min
npm run worker:radar      # radar RainViewer, cada 10 min
npm run worker:nowcast    # el radar europeu (OPERA) i la previsió de dues hores · darrere de worker:radar
npm run worker:warnings   # avisos AEMET, cada 15 min · necessita .env.local
npm run worker:air        # qualitat de l'aire i pol·len, cada 12 h
npm run worker:forecast   # predicció · accepta --tiers=A,B,C, --fill i --stations-only
npm run worker:history    # rècords i normals, un cop al dia
npm run worker:cameres    # cameres de muntanya de FGC, cada hora
npm run worker:muntanya   # neu, obertura d'estacions i meteo d'FGC, cada hora
npm run worker:field      # el camp de vent del mapa · cada hora, i al final de `prediccio.yml`
npm run worker:verify     # quant encerta cada model, contra la XEMA · un cop al dia
npm run worker:compare    # la temperatura d'ara de les fitxes contra la dels models · un cop al dia
npm run worker:hora       # la temperatura de les fitxes contra la de yr.no, ara i cada hora de demà · cada hora
npm run worker:push       # avisos taronja i vermells al mòbil · darrere de worker:warnings, cada 15 min
npm run worker:plans      # plans de Protecció Civil activats · darrere de worker:warnings, cada 15 min
npm run worker:google     # Google contra la fitxa, en privat · a camp.yml; `-- --check` prova les claus
npm run worker:meteocat   # el Meteocat contra la fitxa, en privat · a camp.yml; `-- --dry` en local
npm run google:encert     # els resultats de Google, en local (llegeix el cubell privat)
```

Pruebas:

```bash
npm run test              # topónimos, astronomía, hora cero de la predicción, buscador y frases
npm run test:search       # lo que el buscador tiene que encontrar y lo que no
npm run test:climate      # los meses y los años que el histórico tiene que descartar
npm run test:hours        # qué tramo del reloj describe cada valor de la predicción
npm run check:credentials # a qué clave le queda poco. Lo corre `credencials.yml` cada lunes
npm run check:jsonld      # que cada tipus de pàgina segueixi portant el seu marcatge
npm run check:coherence   # que una fitxa no es contradigui · contra l'HTML servit, com l'anterior
                          # els dos els corre `web.yml` després de cada desplegament i cada dia
npm run check:workflows   # claus repetides, `npm run` inexistents i workflows sense feines
npm run check:castella    # que al castellà no hi quedi català · contra el servidor en marxa (docs/14)
npm run check:widget      # que al widget no hi quedi res tallat i sigui una sola petició · amb Chrome
npm run test:colors       # que el color que rep el mapa sigui el que pinta el navegador
npm run test:wind         # que el vent vagi cap on ha d'anar · amb `-- --api`, contra la marinada
npm run test:warnings     # que la pila d'avisos d'un lloc no perdi mai cap avís
npm run test:sky          # que el cel del titular digui el temps, i el contrast del text
npm run cels              # els dotze cels de cop a /__cels.html, per mirar-los de costat
npm run test:rain         # la pluja dels dos dies que la sèrie diària encara no té
npm run test:route        # el temps d'un itinerari caminant-lo, i la temperatura a dalt
npm run test:qc           # quina temperatura es descarta per les veïnes, i sobretot quina no
npm run test:push         # que al mòbil no arribi cap groc, cap taronja de nit ni cap avís repetit
npm run test:narrative    # las frases, con perfiles de lluvia sintéticos, y con aviso encima
```

## Cómo se trabaja: en una rama, y se fusiona por lotes

> **Desde el 2 de octubre de 2026 esto ya no aprieta igual.** El proyecto está en el plan
> Pro de Vercel, y un despliegue pesa **29 MB**, no un gigabyte: las páginas con datos de ahora
> se generan en cada petición y ya no se pregeneran (ver «Les pàgines amb dades d'ara» en
> `next.config.ts`). El build pasa de 1.326 páginas a 29. Se sigue trabajando en rama y
> fusionando por lotes —por orden y porque `main` es lo publicado—, pero ya no por cuota. Lo
> de abajo se queda como historia de por qué se llegó aquí.

**Un despliegue de este proyecto pesa casi 1 GB.** No es una fuga: es lo que
ocupan las 1.326 páginas que el build pregenera, a ~1,2 MB cada una —el HTML, su
carga RSC, y otra vez la carga RSC dentro de `.segments/`, que Next 16 escribe
por duplicado—. Medido el 20 de septiembre de 2026 sobre `.next/server/app`:

```
956 MB   .next/server/app        1.326 páginas
299 MB     senderisme/           los 683 itinerarios
104 MB     estacions/            las 189 estaciones
```

Con el plan gratuito de Vercel eso son **diez despliegues al mes**, y cada push
a `main` es uno. Durante el rediseño se hicieron unos noventa: 90,54 GB de un
techo de 10, y la cuenta entera —con los otros tres proyectos dentro— se paró.

Así que:

- **Se trabaja en una rama.** `main` es lo que está publicado, no un diario.
- **Antes de empujar nada, `npm run check`**: los workflows, el lockfile, los dos
  proyectos de TypeScript, el lint y las pruebas. Es lo mismo que corre `ci.yml`
  **menos el build**, que se queda fuera a propósito: necesita llegar al almacén
  y detrás de un proxy corporativo se cae por tiempo de espera. Lo hace el CI.
- **La rama se fusiona por lotes**, no arreglo a arreglo. Un pull request lanza
  `ci.yml` entero —build incluido— y la fusión produce **un** despliegue.
- **Los despliegues de previsualización están apagados**, en
  **Settings → Build and Deployment → Ignored Build Step**, con el preajuste
  **«Only build production»**. Sin eso, ramificar **empeora** la cuenta en vez de
  arreglarla: cada push a la rama construiría igual, y serían más despliegues, no
  menos.

  Dos cosas de ese ajuste que no son evidentes. La primera: **los códigos de
  salida van al revés** de lo que parece —`exit 0` cancela el build y `exit 1` lo
  deja pasar—, así que un script escrito «a lo natural» construye justo lo que
  querías saltarte. El preajuste evita tener que acordarse. La segunda: un build
  cancelado **sigue contando como despliegue** para el límite diario y para los
  turnos de construcción; lo que no genera es salida, que es lo que ocupa el
  gigabyte.

  Vive fuera del repositorio, así que no hay manera de que una prueba lo note. Si
  un día vuelven a aparecer despliegues de previsualización, es esto.

Lo que de verdad lo arreglaría es que una ficha no pese 571 kB —de los cuales el
**62 % es la carga RSC**, que es el mismo contenido escrito otra vez para poder
hidratar—. Mientras siga así, cada mejora del sitio cuesta un gigabyte.

## Cómo se escribe lo que lee el usuario

El razonamiento va en el código; en la página va lo que el lector necesita saber.
Son dos textos distintos y confundirlos se nota. Tres reglas, salidas de una
revisión de las 360 frases largas que el sitio renderiza:

- **La página no habla de sí misma.** «Ensenyar una verda d'abans-d'ahir com si
  fos d'ara és el pitjor que podria fer aquesta pàgina» explica *nuestra*
  decisión. Al lector le sirve: «la posa un socorrista quan és de servei, i fora
  d'horari no s'actualitza». Misma honestidad, sin la justificación.
- **Registro neutro.** Nada de «quatre gotes», «de debò» ni «tomba una para-sol».
  Se dice qué pasa —plugim, no arriba a mullar el terra— que además es
  comprobable.
- **Sin pullas a la competencia.** «Les estacions que hi ha de veritat» o «la
  pregunta que la gent fa de veritat» marcan que nosotros sí y otros no. Eso no
  es información.

El tratamiento es **de vós** en todo el sitio (`consulteu`, `podeu`, `vostre`).
No hay ni un «tu», y conviene que siga así.

## Principios que no se negocian

**La ingesta está desacoplada del renderizado.** Ninguna petición de un usuario dispara jamás
una llamada a una API externa. Los workers escriben en `data/cache/`; las páginas leen de ahí.

**Sin dato verificado no se publica.** Una ubicación sin coordenada fiable no tiene página. Vale
más un sitio con 4.293 páginas correctas que uno con 11.019 inventadas.

**No se llama "limítrofe" a lo que solo está cerca.** La colindancia real sale de las líneas de
frontera del ICGC (`relation: 'adjacent'`); la proximidad es `'nearest'` y se etiqueta distinto.
Esa diferencia acaba en el texto de las páginas.

**Se dice de dónde viene cada número.** Estación, distancia, desnivel y hora de la lectura.
Cumple CC-BY y es la mejor decisión de producto del sitio.

**No se promete precisión no demostrada.** Mientras no exista la verificación de la fase 4, los
modelos pesan igual y la página lo dice.

**Las frases se generan con plantillas, nunca con un modelo en tiempo de ejecución.** Con 4.293
páginas, un generativo produce cuatro mil afirmaciones que nadie ha comprobado. `describe.ts` y
`narrative.ts` son deterministas y auditables, y si el dato no está, la frase no se escribe.

**Cero JavaScript propio es una regla de las páginas territoriales, no del sitio.** Los mapas
interactivos y el tauler viven en `/mapa` y `/tauler` y cargan su código solo ahí.

Hay **seis** `'use client'` en el proyecto, y ninguno cambia una ficha de lugar:

- `SiteSearch.tsx`, el cuadro de búsqueda de la cabecera. Va en todas las páginas, así que el
  coste se midió antes de ponerlo: **1.546 bytes en gzip**, la diferencia de sumar todos los
  fragmentos de `.next/static/chunks` con y sin él. Es tan poco porque el runtime ya estaba
  —ver la tabla de abajo—. Lo que **no** se hizo fue bajar el índice al navegador: los
  sugerimientos los contesta `/api/cerca`, que solo llama quien escribe.
- `RadarMap.tsx`, el radar, y solo en `/radar` (6 de octubre de 2026). Es el mapa de MapLibre
  que se mueve, con la pluja de las dos últimas horas, la temperatura municipio a municipio, el
  viento y los avisos, y los controles del radar: la hora en grande, «Reprodueix» y la barra.
  Hasta ese día eran dos páginas —`/radar`, una imagen fija con el reproductor hecho de CSS, y
  `/mapa/interactiu`— y la que dejaba ver dónde cae la lluvia era la que costaba encontrar.
  `/mapa/interactiu` redirige a `/radar`. Este **no** es una mejora encima de algo que ya
  funcionaba: sin script, lo que se ve es la última imagen del radar dibujada por el servidor.
  `/mapa` sigue siendo el SVG de servidor de 10 kB que enlazan las 43 comarcas. MapLibre son
  unos 200 kB y entra con un `import()` dentro del efecto: ninguna otra ruta lo toca.
- `MenuClose.tsx`, dentro del menú del móvil (4 de octubre de 2026). No renderiza nada:
  cierra el `<details>` al pulsar un enlace, fuera o Escape. Sin él el menú se quedaba
  abierto encima de la página nueva, porque `<Link>` navega sin recargar la cabecera. Lo
  abre siempre el navegador, así que sin JavaScript el menú funciona igual que antes.
- `src/app/error.tsx`, la página de cuando algo falla en el servidor (5 de octubre de 2026).
  Next obliga a que una frontera de errores sea de cliente. No tiene estado ni efectos, y solo
  actúa cuando hay un error.

- `PushAlerts.tsx`, los avisos al móvil, y solo en `/avisos/alertes` (4 de noviembre de 2026).
  La ficha enlaza con un `<a>` normal —y solo cuando la función está configurada—. Una
  suscripción la crea el navegador, así que sin JavaScript la página dice qué hace falta.
  Registra `public/sw.js` **solo cuando alguien lo activa**: ese service worker no tiene
  `fetch`, no guarda nada y solo enseña la notificación.

- `WidgetBuilder.tsx`, el configurador del widget, y solo en `/widget` (13 de noviembre de 2026).
  Las casillas redibujan la vista previa al momento, que es lo que pide una herramienta. El
  widget que se pone en otra web **no** es esto: es HTML de servidor sin React
  (`src/lib/widget.ts`), con un solo script de una línea que anuncia su altura.

El buscador y el menú son mejoras **encima** de algo que ya funcionaba sin JavaScript, y lo
dejan funcionando: el buscador sigue siendo un `<form method="get">` que abre `/cerca` —por eso
esa página existe aunque ya no esté en el menú— y el menú es un `<details>`.

Lo que hay que dejar de decir es la cifra que acompañaba a la regla.
Medido con `next start` sobre `/maresme/malgrat-de-mar`:

| | crudo | gzip |
|---|---|---|
| HTML de verdad | 192 KB | **21 KB** |
| Carga RSC incrustada, que lo duplica | 320 KB | 30 KB |
| Runtime de React y Next, en seis ficheros | — | 137 KB |

O sea: el HTML sí baja de 40 KB, pero **la página no**, y hidratar hidrata. Los 167 KB que
sobran son el suelo del App Router y no los pone ningún componente nuestro. Decir «sin
hidratación» era falso y hay que decirlo así hasta que se decida qué hacer.

## Cuotas: la restricción que manda

Open-Meteo factura **ubicaciones**, no peticiones (10 variables × 7 días × 1 ubicación = 1
llamada). Refrescar los 3.190 puntos con 5 modelos son 15.950 unidades contra un límite diario
de 10.000: no cabe ni una vez al día. De ahí la política de modelos por nivel en
`scripts/workers/forecast-refresh.ts`.

`QuotaGuard` corta al 95 % y degrada al 80 %. No lo desactives para "hacer una prueba rápida".

**La calidad del aire tiene contador aparte.** `air-quality-api.open-meteo.com` no comparte cuota
con la de predicción, y por eso el bloque de aire cabe sin quitar ningún modelo. Se contabiliza
como `open-meteo-air`, nunca junto: mezclarlos da una lectura falsa en las dos direcciones.

Y **no se pide un punto por ubicación**: CAMS trabaja a 0,1° (11 km), así que la unidad de
consulta es la celda (`src/lib/air-grid.ts`). De 3.190 puntos salen 372 celdas — un décimo de la
cuota para exactamente la misma información.

## Rarezas de las fuentes, ya descubiertas a base de golpes

- **Una clave que caduca no avisa, y la fecha vivía en un comentario.** La de AEMET dura
  **90 días**. El día que muera, el worker de avisos fallará, la tarjeta de avisos desaparecerá
  de las 4.293 fichas y el web seguirá saliendo entero: ni una página en blanco, ni un error
  visible, solo un bloque que ya no está. La fecha va ahora en `AEMET_API_KEY_EXPIRES`, y hay un
  workflow **aparte** —`credencials.yml`, semanal— que falla con 45 días de margen. Aparte a
  propósito: si fuera un paso del worker de avisos, el día que fallara dejaría el web sin avisos,
  que es justo lo que intenta evitar, y un run en rojo querría decir dos cosas distintas. Una
  clave **sin fecha registrada cuenta como caducada**: «no sé cuándo caduca» es el estado que
  llevó hasta aquí. Y `/estat` lo enseña en cada fuente que tenga clave.
- **Una variable que existe en el repositorio pero no está en el `env:` del workflow no existe
  para el worker.** `AEMET_API_KEY_EXPIRES` se puso como variable del repositorio y `/estat`
  siguió sin decir nada: `credencials.yml` sí la pasaba y `avisos.yml` no, así que el worker de
  avisos publicaba `credentialExpiresAt: null` en el registro de frescura y la página lo leía
  como «esta fuente no tiene clave». Ni un error, ni un run en rojo, y la variable estaba bien
  puesta. Si un worker lee una variable, **el workflow que lo lanza tiene que pasársela**, y la
  comprobación es mirar la página que la enseña, no el ajuste de GitHub.
- **Open-Meteo devuelve `nan` sin comillas** cuando un punto cae fuera del dominio de un modelo.
  No es JSON válido. Hay que sanear el texto antes de parsear.
- **La XEMA no rellena `codi_estat` en los datos recientes.** Filtrar por `'V'` deja la web sin
  ningún dato actual. Se etiquetan como provisionales.
- **El retraso de la XEMA es de 45 a 65 minutos**, variable. Nunca presentes la lectura como si
  fuera de ahora mismo.
- **El Nomenclàtor es de 2021 y dice 42 comarcas. Son 43** desde que se creó el Lluçanès.
- **El dataset de centroides `9aju-tpwc` trae dos filas basura** (`999998`, `999999`).
- **El futuro del radar no sale de un radar, y no puede salir de uno.** La API pública de
  RainViewer devuelve `nowcast: []`, y el Meteocat sí tiene nowcast —advección pySTEPS, +60 min
  en pasos de 6— pero **no está en su API**: se vende por contrato bilateral, y sus condiciones
  de uso prohiben expresamente «difondre a tercers», así que un web público entra en tarifa de
  difusión. Comprobado contra su documentación en septiembre de 2026; el detalle y los precios
  están en el hoja de ruta. Lo que sí teníamos es **nuestra propia predicción**: 3.190 puntos, uno
  cada 3,2 km, hora a hora, que `forecast-field.ts` pintaba como un campo sobre el mismo mosaico
  y se concatenaba a los marcos del radar, con una leyenda que decía dónde acababa el radar y
  empezaba el modelo.
  **Desde el 29 de septiembre de 2026 no se enseña en ninguna parte, y ya no se hace.** El
  usuario lo vio feo y el radar volvió a ser solo pasado y presente, en `/radar`, en
  `/mapa/interactiu` y en la ficha; dónde lloverá lo dicen las horas de la ficha, en milímetros.
  Las imágenes se quedaron sin lector, así que el worker dejó de pintarlas y de publicarlas, y se
  borraron `precipField()`, `src/lib/field.ts` y la ruta `/camp/`. El worker **sigue
  corriendo**, con el mismo nombre, porque del mismo recorrido sale el viento de
  `/mapa/interactiu`; del anillo de fuera ya solo se pide el viento. Quitar la lluvia **no ahorra
  cuota** —ver «El vent amb partícules»—: ahorra, en cada vuelta, las escrituras en R2 de las
  imágenes que cambian y de su índice, y más de la mitad del tiempo del worker. Lo que ya estaba
  en R2 bajo `field/` lo puede borrar alguien a mano, **menos `field/voltant.json`**, que es el
  anillo y sigue en uso.
  Y una trampa que salió al hacerlo: **quitar los marcos de predicción apagó también el viento
  de `/mapa/interactiu`**, sin ningún error. La página solo le pasa la capa al mapa si cada hora
  del viento coincide con un marco de la barra; con la barra solo de radar, que es pasado, no
  coincide ninguna, el botón «Vent» no se pinta y las partículas no salen. Qué hacer con eso está
  en `docs/12`, «Lo que falta».
- **La pluja del model s'acabava dins del mapa, i això no es llegeix com «aquí no en sabem».**
  (El campo de lluvia ya no se hace desde el 29 de septiembre de 2026. Queda el anillo, que
  ahora solo pide viento, y las lecciones de dibujo, que valen para cualquier campo.)
  Los 3.190 puntos son de Catalunya, así que el campo de lluvia se cortaba en seco en la raya de
  la frontera y en la costa, con medio encuadre en blanco. Se arregló **sin inventar nada**: no
  se estira el valor del punto más cercano —eso sería dibujar lo que no sabemos— sino que se le
  pide la predicción también al mar, a Francia y a Aragón, en una malla de 0,25° (un punto cada
  25 km). Son 129 puntos, **129 unidades de cuota al día** —el 1,3 % del techo— porque se piden
  una sola vez por serie y se reaprovechan en cada repintada; van a su propio trozo
  (`field/voltant`) porque solo los lee el worker. Fuera se dice: la leyenda distingue los 3,2 km
  de dentro de los 25 de fuera.
  Tres cosas que costaron una vuelta cada una, y las tres eran de dibujo y no de datos:
  **un punto aislado con `1/d²` pinta un disco uniforme de su valor con el borde cortado**
  —si es el único que contribuye, la media ponderada es él mismo valga lo que valga la
  distancia—, así que el mar salía a lunares de 30 km; se apaga el peso con `(1 − d/r)²`, que es
  la ponderación de Shepard modificada, y el disco se funde en vez de acabarse. **Una paleta a
  escalones sobre un campo suave dibuja curvas de nivel**: encima de Catalunya no se veía
  —el campo cambia deprisa y salen finas y torcidas, como las de un radar— pero encima del mar
  cada umbral se convertía en un rectángulo y el mapa parecía de baldosas; se interpola entre
  los peldaños. Y **el umbral de abajo también es un borde duro**: se le puso un peldaño
  transparente a 0,05 mm/h para que la mancha se funda por fuera.
  El margen de la malla va un paso por fuera de la ventana visible a propósito: sin él, el
  desvanecimiento del último punto caería **dentro** del mapa y parecería que la lluvia se acaba
  en el marco.
- **El campo se repinta cada hora, y comparar con el disco para no repetir escrituras no
  funciona.** (Desde el 29 de septiembre de 2026 lo que se rehace cada hora es solo el
  viento, con la misma comparación contra el índice publicado.) Se pintaba solo cuando se
  refrescaba la predicción —cuatro veces al día— y como la
  página únicamente enseña las horas que no han pasado, **el futuro del radar se iba encogiendo**:
  con el último refresco a las 17:00 UTC, a las nueve de la mañana siguiente no quedaba ninguna.
  Ahora hay `camp.yml` cada hora. Entre dos vueltas once de las doce imágenes son idénticas, así
  que se comparan y no se vuelven a subir — pero **la comparación tiene que ser contra el índice
  publicado, no contra el fichero del disco**: en GitHub Actions el disco arranca vacío, así que
  mirándolo la comparación sale siempre negativa y se subirían las doce cada hora. Escrito
  primero con `existsSync`, iba bien en local y no habría hecho nada en producción. Cada hora
  lleva su `hash` en el índice. Medido: primera vuelta 14 ficheros, segunda 2.
- **Un mapa pequeño no puede llevar el país entero dentro.** (El bloque se retiró el 29 de
  septiembre de 2026; la regla vale para cualquier mapa pequeño.) El bloque «Cap on va la pluja» de
  la ficha eran cuatro cuadros de 100 km —el último radar y las tres horas siguientes— y la
  primera versión volcaba las 43 comarcas en cada uno: **320 kB de coordenadas, cuatro veces**,
  247 kB en gzip añadidos a una página que pesa 72. Dos arreglos, y los dos hacen falta:
  `comarcaPathsNear()` se queda con los trazos cuya caja toca la ventana —6 de 130 en el
  Portús— y van una sola vez en un `<defs>` que los cuatro cuadros referencian con `<use>`.
  Quedan **19 kB**. La ventana la calcula `windowOf()` una vez y la usan los dos lados: quien
  elige qué fronteras se envían y quien recorta el dibujo. Con dos cálculos, un día se enviarían
  las de un trozo y se recortaría otro.
- **El bloque de la ficha solo salía cuando la predicción de ese punto daba lluvia** (retirado con el anterior), y la puerta la
  mira la predicción y no el radar: un eco a cien kilómetros que se va hacia Francia no hace que
  la ficha de un pueblo de Ponent tenga que enseñar un mapa. Un mapa de lluvia sin lluvia no es
  información, es ruido en 4.293 páginas. Y el primer cuadro **siempre tiene más color que los
  otros** —medido en el Portús: 17 % de la ventana con eco de radar y 1,8 % con lluvia prevista, a
  la misma hora— porque un radar ve gotas en el aire y el campo pinta milímetros en el suelo. No
  se contradicen, pero quien lo mira leería que la lluvia se está acabando: el pie lo dice.
- **Una variable CSS solo la heredan los descendientes, y una `var()` vacía invalida la
  declaración entera.** `--rcycle` estaba en `.rmap` y el rótulo de la hora vive en `.rbar`, una
  rama hermana: `animation: rframe var(--rcycle) linear infinite` no era una abreviatura con un
  valor malo, era una abreviatura **inválida**, y el navegador la tiró en silencio. En el
  inspector solo se veía `animation-name: none`. Va en la figura, que es el padre de las dos.
- **Un `id` del DOM no se puede derivar de un número que puede no serlo.** Los doce marcos de
  futuro del radar salían del índice del campo con `"time": null` —`Math.floor(NaN / 1000)` es
  `NaN` y `JSON.stringify` lo escribe como `null`— así que compartían `id="rf-null"`: medido en
  la página publicada, **diez radios con el mismo id y sesenta reglas de CSS apuntando al
  mismo**. Al llegar a la predicción se encendían todas las horas a la vez, superpuestas, y la
  barra dejaba de mover nada. Ni un error, ni una ejecución en rojo, y las doce imágenes eran
  correctas. El defecto era `${t}:00:00Z` sobre una cadena que ya acaba en `:00`; y escrito bien
  tampoco habría valido, porque esas horas son de Madrid y no UTC —para eso está `madridToUtc`—.
  Ahora `epochOf` lanza si no puede fechar, el worker lanza si dos horas comparten instante, y la
  página descarta las horas sin instante y las que chocan con un marco de radar.
- **El tilecache público de RainViewer solo llega al zoom 7.** Del 8 en adelante devuelve un PNG
  que dice «Zoom Level Not Supported» **con código 200 y tipo `image/png`**: se descarga, se
  guarda y se pinta sin que nada falle. Se detecta porque todas las teselas del marco salen byte
  a byte idénticas **y con tinta**: una tesela sin lluvia es transparente del todo y pesa siempre
  lo mismo, así que en una noche seca las cuatro también son iguales. Comprobándolo por el
  tamaño, el 14 y el 25 de octubre y el 1 de noviembre de 2026 una tesela seca pesó lo mismo
  que el cartel y el worker abortó con un radar correcto. Ahora `isBanner()` en `radar.ts`
  mira los píxeles con `sharp`, y no escribe nada en el disco hasta haberlo mirado. **Vuelto a medir el 9 de septiembre de
  2026**, porque es la pregunta que se hace todo el mundo al comparar con meteo.cat: z7 son
  63.364 bytes de imagen buena y z8 y z9 son 3.269 bytes idénticos del cartel. Por eso las
  zonas de `/radar` amplían la misma imagen y no aparece más detalle: el que sí tiene zoom de
  verdad es el Meteocat, con su propio compuesto, y sus condiciones prohiben redistribuirlo.
- **En catalán el artículo forma parte del topónimo y se contrae.** «de el Prat» y «a el Prat» son
  faltas visibles; usa `deName()` y `aName()` de `src/lib/format.ts`, nunca concatenes la
  preposición a mano. Lo mismo con los meses: `monthOf()`, porque es «d'agost» y «de setembre».
- **Las comarcas llevan artículo y el fichero del ICGC no lo trae.** Es «l'Alt Camp», «el Bages»,
  «les Garrigues» — y **Osona** es la única sin artículo. Hay tabla de las 43 en `format.ts`:
  `comarcaName()`, `deComarca()`, `aComarca()`. No hay regla que lo deduzca de la terminación.
- **`Date.now()` dentro de un componente hace saltar `react-hooks/purity`** y el lint es un error,
  no un aviso. La hora del reloj es un dato: se calcula en `src/lib/weather.ts` y llega por props.
  Es lo que hizo aparecer `dayFraction` en `Astronomy` y `ageMin` en `radar()`.
- **`?? 0` sobre un dato que puede faltar convierte una laguna en un cero medido.** El contador de
  días sin lluvia daba 398 en el Port de Barcelona, que no tiene pluviómetro. Un dato ausente
  corta la cuenta; no la alimenta.
- **`worker:history --station=XX` fusiona, no sustituye.** Antes sustituía, y una comprobación de
  una estación dejaba el fichero con una sola: el bloque de clima desaparecía de las 4.293 páginas
  sin que nada diera error.
- **Un total del mes en curs s'ha de dir amb quants dies cobreix.** «Hi sol ploure 86 mm, i
  aquest mes en porta 0 mm» era cert el 4 de setembre —la sèrie diària va dos dies enrere i
  només tenia l'1 i el 2— i es llegia com que no hi havia plogut. Comparar dos dies contra la
  normal de trenta no és comparar res. Es va veure perquè el bloc de pluja acumulada, a la
  mateixa pàgina i just a sobre, deia 168,8 mm en trenta dies.
- **Ordenar aparells no contesta una pregunta sobre boscos, i canviar-ne el títol tampoc.**
  `/bolets` obria amb «on més ha plogut és a Torredembarra», que és on hi ha un pluviòmetre i on
  va descarregar la tempesta. Es va retitular —«pluja acumulada per estació»— i seguia sent una
  llista d'aparells ordenada; el 8 de setembre de 2026 **es va retirar**. La pregunta es fa d'un
  lloc concret i es contesta a la fitxa d'aquell lloc amb `RainBlock`, i l'acumulat de la xarxa
  és a la llista de pluja de `/ranquings`. L'adreça redirigeix permanentment des de
  `next.config.ts`: una URL publicada no es deixa caure en un 404. Es corregiria de debò amb una
  capa d'usos del sòl, que no tenim.
- **La serie mensual va a su propio trozo, y no al del histórico.** Son 457 meses en la estación
  más antigua —desde septiembre de 1988— y meterlos en el trozo del histórico lo llevaba de 10 kB
  a 51. Ese trozo lo leen **las 4.293 fichas de pueblo** y ninguna enseña la serie: solo la ficha
  de la estación. `climateShard()` en `shards.ts`.
- **Un mes incompleto no es un mes frío, y un año al que le falta enero sale más cálido.** Todo
  `src/lib/climate.ts` descarta en vez de promediar lo que hay: meses con menos de 25 días fuera,
  años con menos de 12 meses fuera. Sin eso, una avería de dos semanas se lee como clima.
- **Un contador sin sensor no es un cero: es que no se mide.** Los cinco contadores del año se
  daban siempre, así que la Tosa d'Alp publicaba «0 dies de pluja l'any» a 2.478 m y el Pantà de
  Sau, «0 dies d'estiu». Se piden a `records`: `extremeOf` devuelve null cuando **no hay ni una
  fila** de esa variable, mientras que una serie de ceros —una estación en un sitio muy seco— sí
  devuelve extremo. Misma regla en la tabla diaria: las columnas salen de lo que esa estación
  tiene, porque siete columnas fijas para una variable eran treinta filas de guiones. Y en esa
  tabla, **0 mm medidos y ninguna medida se pintaban igual**: ahora el cero es un cero.
- **Contar los años de la serie en un solo conjunto para todas las variables convierte la falta
  de un sensor en un cero medido.** `normalsOf` sumaba la lluvia y la dividía entre los años que
  le daba la temperatura, así que una estación con termómetro y sin pluviómetro publicaba
  **«hi sol ploure 0 mm» en los doce meses**: la Tosa d'Alp, a 2.478 m, con 145 meses de serie y
  ni un registro de precipitación. Es el `?? 0` de la racha seca otra vez. Cada variable lleva su
  propio conjunto de años —`years` y `precipYears`— y sin ninguno la normal es **null**, no cero.
  Se vio contando por qué 24 estaciones no situaban el mes en curso, no mirando la página.
- **Cuatro estaciones de la XEMA solo miden lluvia, y pedírselo todo las deja sin página.** El
  Pantà de Sau, Sant Joan de les Abadesses, la Roca del Vallès - ETAP Cardedeu y Navès no
  tienen termómetro: `tMean`, `tMax` y `tMin` son nulos en toda la serie. Sau lleva **368 meses
  completos de pluviómetro** —treinta años— y, mientras los años se filtraban exigiendo media de
  temperatura, la sección de histórico no les enseñaba **nada**: ni el gráfico de lluvia que sí
  tenían. La regla es que **cada dibujo se gana con sus propios datos** —`rainYearsOf` aparte de
  `yearsOf`, y `sameMonthAcrossYears` sin exigir temperatura— y que el pie diga por qué falta lo
  que falta: «aquí no es mesura la temperatura», no «falten anys». La otra dirección también
  existe: la Tosa d'Alp tiene once años de temperatura y **cero** de lluvia completa.
- **La lluvia no se compara por meses: se compara por años.** Cinco días dicen algo de la
  temperatura de un septiembre —las medias diarias se parecen entre ellas— y no dicen **nada** de
  su lluvia, que la pone una tormenta de dos horas. Lo que tiene respuesta es el acumulado, y
  contra el mismo tramo: del 1 de enero al 5 de septiembre frente al 1 de enero al 5 de
  septiembre de cada año. Contra la media anual no, por lo mismo que en temperatura: decir en
  septiembre «hi solen caure 480 mm i en portem 312» sugiere un déficit de 168 que no existe,
  porque faltan octubre y noviembre, que son los que más traen. `rainProgressOf`.
- **A una suma le duelen los huecos mucho más que a una media**, y por eso la cobertura que se
  le exige es del 90 % y no del 80. Cada día que falta es agua que no se cuenta, **siempre hacia
  abajo**, así que un año con tres semanas de pluviómetro parado sale seco. Si el hueco está en
  el año en curso no se publica nada: la cifra que se enseñaría sería la corta.
- **La racha seca más larga no se puede buscar sobre la serie entera.** La mediana de días
  perdidos por año en la XEMA es **cero** —casi todos los años están completos— pero cada
  estación tiene un puñado que no: Tàrrega tiene 12 agujereados de 32. En un año al que le
  faltan 22 días repartidos, una sequía de 60 tiene dos tercios de probabilidades de toparse con
  uno y salir partida en dos de 30, y como los años agujereados son los viejos, **el récord se
  iría siempre a los recientes**. Se busca solo dentro de los años completos y se publican los
  dos números: sobre cuántos se ha buscado y cuántos tiene la serie. Y solo cuentan las rachas
  **cerradas por lluvia a los dos lados**: una que se corta porque se acaba el año medible o
  porque la serie llega hasta hoy es una cota inferior, no un récord —Fogars de la Selva
  publicaba «103 dies, del 20 de setembre al 31 de desembre», y ese 31 de diciembre no lo
  eligió el tiempo—. Comprobado después: 41 de 179 récords caen en 2026 y 34 en 2011, que son
  las dos sequías reales, y el más largo de todos es de **1998**.
- **«No consta» tapaba dos cosas distintas en el último chaparrón.** Salía tanto cuando un día
  sin dato cortaba la cuenta como cuando se había podido mirar la ventana entera sin encontrar
  un solo día de más de 5 mm. En Tàrrega, con 8,1 mm en treinta días repartidos en llovizna, la
  respuesta buena era «fa més de 45 dies», que es justo lo que quiere saber quien lo mira.
  `dryDaysChecked` dice hasta dónde se ha podido mirar hacia atrás.
- **Una anomalía del mes en curso medida contra la normal del mes entero mete dentro la deriva
  del propio mes.** Los cinco días que la serie tenía de septiembre de 2026 en Raimat daban
  **+6,9 °C** contra la normal de septiembre y **+4,8 °C** contra esos mismos cinco días de los
  otros 37 años: 2,1 °C de aquella cifra no eran anomalía, era que la primera semana de
  septiembre es más cálida que el septiembre medio. La cifra grande de la ficha sale ahora de
  `monthProgressOf`, que compara el mismo tramo; `monthAnomaly` se queda de respaldo para las
  series cortas y entonces la página dice contra qué se compara. Y la comparación de tramo
  descarta el año pasado al que le falte más del 20 % de los días de la ventana: con cuatro de
  cinco días ya no es la misma semana. Prueba: `npm run test:climate`.
- **La tendencia se calcula por mínimos cuadrados y no restando el primer año al último.** Con
  dos puntos, un año excepcional en cualquiera de los dos extremos decide el resultado entero.
  Y no se dibuja por debajo de 15 años completos: con menos, el pendiente de una serie de
  temperaturas es ruido con un signo. Medido sobre la red: 134 de 135 estaciones con serie
  suficiente dan pendiente positiva, mediana **+0,45 °C por década**.
- **El dataset diario `7bvh-jvq2` lleva dos días de retraso.** Su última fila el 31 de agosto era
  del 29, así que «ahir» nunca sale de ahí: los extremos de ayer los da el agregado semihorario
  del worker de observación.
- **El sensor de nieve miente en verano y el portal lo marca como bueno.** Daba 12 cm en Das el
  28 de agosto con la mínima en 9,3 °C, con el estado `Representatiu`. Hay un filtro físico en
  `xema-history.ts`: el espesor solo puede crecer un día que haya helado.
- **La dirección del viento diario también va en tres alturas** (1515/1516/1517, como los códigos
  semihorarios 30/48/46). Pidiendo solo la de 10 m, 87 de 189 estaciones se quedan sin rosa.
- **El registro de sequía `i5n8-43cw` anota cambios, no lecturas.** El último es de mayo de 2025 y
  628 de 630 municipios están en normalidad. No se muestra nunca sin la fecha del último cambio.
- **Las coordenadas de la ACA vienen en UTM 31N.** Hay conversor en `scripts/lib/geo.ts`,
  verificado porque cada embalse cae dentro del municipio que lleva en el nombre.
- **La XVPCA (`tasf-thgu`) no es un dato en vivo: lleva ~20 h de retraso.** Se escribe una vez
  al dia de madrugada y la fila del dia en curso se queda en la hora 4. Es la medida de *ayer*,
  y asi se presenta. El CO viene en mg/m3 y el modelo en ug/m3.
- **Socrata omite los campos nulos.** La ausencia de `h05` no es un cero: es que no esta. Una
  media diaria calculada solo sobre las horas presentes no es una media diaria.
- **En el registro de platges (`4baz-cjv2`), `coordenada_x` es la latitud y `coordenada_y` la
  longitud.** Al reves de lo que dicen los nombres. Y `estat_data` va en DD/MM/YYYY con una T.
- **Una bandera de platja caduca.** La ponen los socorristas de servicio; fuera de horario la
  ultima fila se queda ahi. Umbrales en `src/lib/sea.ts`: vigente < 3 h, se ensena < 12 h.
- **La predicción va partida en 43 ficheros y `forecastFor` necesita `loc.comarcaCodi`.** Sin él
  no busca en ninguna parte y devuelve `null` sin dar error: la página sale entera pero sin
  predicción. El punto de un municipio de frontera está duplicado en los dos trozos a propósito.
- **`data/cache/forecast/index.json` se escribe el último, y el orden importa.** Es el que dice
  qué trozos existen; mientras no esté, la aplicación lee los de la vuelta anterior en vez de una
  mezcla de dos refrescos. Si alguna vez se escribe antes, se sirven medias predicciones nuevas
  con medias viejas y ningún dato parece mal.
- **React solo rellena un `<title>` si su único hijo es una cadena.** Con tres hijos —una
  plantilla y dos condicionales— el servidor escribe `<title></title>` vacío y el cliente pone el
  texto: discrepancia de hidratación, y React vuelve a renderizar el árbol entero en el
  navegador. No da ningún error visible. Estuvo así en las rosas de los vientos de las 4.293
  páginas. Compón la cadena antes y pásala de una pieza.
- **Un rótulo que no cabe no se descarta a la primera.** El mapa de comarcas nombraba **26 de
  43**, y las que faltaban eran el Barcelonès, el Maresme, el Baix Llobregat y los dos Vallès: la
  parte del país donde vive más gente. La mitad no fallaban por falta de sitio sino por chocar
  con un rótulo ya puesto —el Vallès Oriental tiene 83 unidades libres—, así que se prueban ocho
  posiciones alrededor; los nombres largos se parten en dos líneas —«Conca de Barberà» mide 132
  unidades y la comarca tiene 79—; y las cinco con **cero** anchura libre llevan el rótulo fuera
  con una línea guía, que es lo que hace cualquier atlas. Con eso, 43 de 43, y medido en la
  página: cero solapamientos entre comarcas distintas.
- **La caja que el build reserva tiene que ser la que el navegador dibuja.** Para la cifra va de
  −22 a +4 respecto del punto, que es exactamente lo que ocupa un cuerpo 26 centrado en −9.
  Dibujarla en cero —quitando ese desplazamiento— la baja hasta +13 y se come su propio nombre:
  cuarenta solapamientos, y la colocación del build sin enterarse de nada, porque ella sigue
  creyendo que reservó bien.
- **La geometría del mapa no se simplifica en cada render.** Las 43 comarcas del ICGC son 14.347
  puntos, unos 154 KB de `path`. `scripts/10-map-geometry.ts` las proyecta, las simplifica con
  Douglas-Peucker a un píxel y las deja en enteros con órdenes relativas: 23 KB, y la aplicación
  solo pone el color. Si tocas la geometría, `npm run data:map`.
- **La proyección del mapa se publica en el JSON, y antes no.** `10-map-geometry.ts` se
  guardaba `minX`, `minY` y `scale` en variables locales, así que el fichero solo servía para
  pintar las 43 comarcas: no había manera de saber dónde cae un punto en grados. Es lo que hacía
  imposible poner playas o estaciones de esquí encima. La fórmula está en `mercator.ts`
  (`mercPoint`, `projectToMap`) y la usan los dos lados — con dos copias, un día se separarían.
- **Pintar de mar todo lo que queda fuera del contorno pinta Aragón y Francia de mar.** En un
  mapa eso no es un detalle de estilo. `CoastMap` deriva el polígono del mar de los 20 puntos
  del modelo: los desplaza 60 unidades tierra adentro —el exceso lo tapan los polígonos de las
  comarcas, que se dibujan encima— y alarga los dos extremos por la tangente. La dirección de
  «tierra adentro» es una referencia fija al noroeste y **no** el centroide: comparando con el
  centroide, en el delta el producto escalar salía −27 sobre magnitudes de centenares, giraba la
  normal hacia el mar y el punto de Alcanar quedaba dibujado sobre el papel.
- **La tinta de la escala de temperatura sale de la luminosidad del color, no de los grados.**
  El umbral estaba puesto a ojo —«a partir de 30 °C, texto claro»— y a 30 °C el fondo tiene un
  72 % de luminosidad: el mapa salía con los treintaytantos en blanco sobre naranja claro. En
  esta escala el extremo cálido nunca se oscurece lo bastante para pedir texto claro.
- **Un worker que fusiona con su estado anterior tiene que leerlo del almacén, no del disco.**
  `readSnapshot()` lee `data/cache/`, y en GitHub Actions ese directorio arranca vacío: «no hay
  nada anterior» y «no lo he sabido leer» acaban siendo lo mismo. Pasó de verdad — un refresco
  del nivel A publicó **350 puntos de 3.190** y dejó sin predicción la mayoría de las 4.293
  páginas, con la ejecución en verde. Usa `pullSnapshot()`, que va al almacén y **lanza** si no
  puede leer.
- **`nth-of-type` cuenta por etiqueta, no por clase.** Las pestañas de `NextHours` emparejan cada
  radio con su panel por posición; con los paneles en `div` y la barra de pestañas también en
  `div`, todos los índices quedaban corridos uno y no se enseñaba ningún panel. Los paneles son
  `<section>` por eso. Y `.tabs > label` no casaba nunca porque las etiquetas viven dentro del
  `.tablist`, no colgando de `.tabs`.
- **Open-Meteo devuelve siempre desde las cero horas del día en que se pide**, y el fichero de
  predicción guarda un solo array de horas para todos los puntos. Un nivel que se refresca hoy y
  otro que se conserva de ayer arrancan en días distintos: sin cuadrarlos, la predicción se
  sirve **corrida un día**, y al siguiente dos. No da ningún error —los números son plausibles,
  solo son de otro día—. Lo cuadra `scripts/lib/forecast-align.ts`, y el desplazamiento se busca
  con `indexOf` y no restándole fechas, porque el domingo del cambio horario tiene 23 o 25 horas.
- **En Open-Meteo, la lluvia de la hora `T` es la que cayó entre `T-1` y `T`.** Su tabla de
  variables lo dice de cinco de las que pedimos —`precipitation` y `snowfall` («Preceding hour
  sum»), `precipitation_probability` («probability»), `wind_gusts_10m` («max») y
  `shortwave_radiation` («mean»)— y del resto dice «Instant». O sea que **en una misma fila
  conviven dos convenios**: la lluvia de las 17 h es la de 16 a 17 y la temperatura de esa
  misma fila sí es la de las 17. El sitio los trataba a los dos como «lo que pasa a partir de
  esta hora», así que las frases decían «de les 15 a les 18 h» para una ventana que el modelo
  situaba de 14 a 17, la columna de mm y la de racha iban una hora tarde respecto de su fila,
  los marcos de futuro del radar llevaban la etiqueta de una hora más que la que pintaban, y el
  resumen diario sumaba de las 23 h del día anterior a las 23 h.
  **Arreglado el 9 de septiembre de 2026** con un solo desplazamiento en `mergeHourly`, que es
  el único sitio donde se casan `times` con los valores: las cinco variables se leen en `i + 1`
  y la última hora de la serie se cae, porque su tramo acabaría fuera. De ahí para abajo la hora
  `T` significa `T → T+1` en todo el proyecto — frases, tabla horaria, resumen diario y campo de
  lluvia del radar—, y `narrative.ts` no necesitó tocarse porque trabaja sobre la serie ya
  fusionada. El worker del campo no pasa por ahí, así que hace el mismo desplazamiento con un
  `slice(1)`.
  Dos cosas que conviene no repetir. La primera: **el total diario de Open-Meteo no sirve de
  árbitro.** Nuestra suma por día coincidía con su `precipitation_sum` al milímetro con las dos
  alineaciones, porque ellos también agrupan el día por etiqueta — o sea que su día natural
  arrastra el mismo desfase. La segunda: **lo que sí lo decide es la física.** La irradiancia es
  cero de noche, y su primera hora con valor son las 08:00 cuando el orto es a las 07:25; si la
  hora `T` cubriera `T → T+1`, las 07:00 tendrían media hora de sol dentro y no serían cero.
  Comprobado en cuatro puntos. `npm run test:hours`, y con `-- --api` se lo vuelve a preguntar
  a Open-Meteo.
- **Un historial de aciertos no se puede construir hacia atrás, y por eso el worker de
  verificación corre desde hoy aunque su resultado no sirva hasta dentro de dos meses.** La
  predicción de ayer no existe en ninguna parte: el fichero se reescribe en cada refresco. Así
  que `forecast-verify.ts` tiene dos mitades y la primera no sirve de nada sola — **captura** lo
  que cada modelo dice de un día que aún no ha pasado, y **puntúa** ese día cuando se cierra,
  contra la máxima, la mínima y la lluvia que han medido las estaciones.
  Tres decisiones que son las que hacen que el número signifique algo:
  **Se prefiere el punto de nivel A aunque no sea el más cercano.** Solo esos llevan más de un
  modelo —los demás únicamente `best_match`, que es el que Open-Meteo elige y no un modelo
  independiente—, así que emparejando por pura proximidad solo 38 de 189 estaciones podían
  comparar modelos. Con el nivel A como preferencia son **138**, y la mediana de la distancia es
  2,7 km: menos que la separación de la malla.
  **Se baja la predicción de la cota del modelo a la de la estación**, con el mismo gradiente que
  usa la página — que por eso vive ahora en `variables.ts` y no en `weather.ts`. Sin corregir, lo
  que se mediría es la diferencia de altura, y castigaría más a los modelos de malla ancha, que
  es exactamente el sesgo que esto tiene que evitar. Con más de 300 m de diferencia no se puntúa:
  ahí lo que se mide es la corrección.
  **El diario sale de `mergeHourly` y `aggregateDaily`**, no de sumar las horas a mano: el
  desplazamiento del convenio horario de Open-Meteo está ahí dentro, y una suma con otro criterio
  compararía el día del modelo con el de la estación corridos una hora.
  Se guardan `n`, la suma de errores y la de valores absolutos, no las medias: una media ya
  calculada no se puede seguir acumulando sin volver a ponderarla, y el día que alguien lo
  hiciera mal el número seguiría pareciendo una media. `/estat` enseña cuántos días lleva.
- **Un bloque de `JSON-LD` que desaparece no rompe nada.** No se ve, no da error y no hay prueba
  que lo note: el día que alguien reordene un `<article>` y el bloque se quede fuera, la página
  seguirá saliendo igual de bien y el buscador dejará de entenderla. Es la misma clase de fallo
  que las 4.293 canónicas apuntando a un dominio ajeno. Por eso hay `npm run check:jsonld`, que
  va **contra el HTML servido** y por tipo de página, no contra la función que lo construye.
  Y lo que ya estaba publicado roto: el `item` de cada miga de pan era **una ruta relativa**.
  Schema.org espera una URL; el navegador la resuelve pero ninguna herramienta la valida, así que
  el rastro de las 4.293 fichas se publicaba mal sin que nada avisara. Ahora las construye
  `breadcrumbLd()` con `absolute()`, en un solo sitio, y el marcado sale de las mismas migas que
  la página enseña — construyéndolas aparte, un día una diría tres al lector y cuatro al robot.
  **`WeatherForecast` no existe en schema.org**: quien lo usa inyecta marcado inválido. Lo que
  hay es `Place`, `BreadcrumbList`, un `WebSite` con su `SearchAction` en el esqueleto —porque un
  robot entra por cualquiera de las 4.293 páginas y puede no pasar nunca por la portada— y un
  `Dataset` en `/dades`, que es el único tipo que describe lo que este sitio tiene de propio.
- **Un worker que peta no deixava rastre enlloc, i el 13 de setembre de 2026 van arribar tres
  matins de correus de «Run failed» sense cap motiu.** `recordFreshness` escriu el perquè i el
  posa a la cua de publicació, però **la publicació només passava al camí bo**: quan el worker
  moria, el motiu es quedava al disc d'un contenidor que s'apaga, `/estat` seguia ensenyant
  l'última execució correcta envellint a poc a poc, i l'única còpia del perquè era el registre
  d'Actions —que demana un testimoni per llegir-lo i caduca—. Ara tots els workers acaben amb
  `reportFailure()`, que publica el motiu abans de sortir.
  La causa d'aquell cop: **la XVPCA va deixar de publicar**. El 10 de setembre no existeix al
  conjunt i el 9 es va quedar amb 22 hores, o sigui que a la finestra de quatre dies no hi havia
  cap dia complet i `air-stations` llançava. Que una font no publiqui **no és una avería nostra i
  no s'ha de comportar com si ho fos**: ara no publica res nou —la instantània anterior segueix
  sent bona i porta la seva data—, deixa dit per què, i surt bé. Qui avisa és el rètol
  d'endarreriment de `/estat`, que és el mecanisme que hi ha per a això. Llançar només es
  justifica quan el que es publicaria seria **fals**; aquí no es publicaria res.
  I el que ho va multiplicar: **el comentari de `diari.yml` deia que cada pas porta `if: always()`
  i dos no en portaven**. Amb `air-stations` en vermell, l'aigua de l'ACA i la verificació de
  models quedaven saltades — tres dies sense adonar-se'n. Un comentari que promet una cosa que
  el fitxer no fa és pitjor que cap comentari.
- **Una clau repetida dins d'un pas no fa fallar cap worker: fa que no se'n executi cap.**
  `diari.yml` va quedar amb `if: always()` dues vegades al darrer pas —una substitució
  automàtica damunt dels tretze workers— i GitHub va rebutjar el fitxer sencer. El correu
  no deia «tal cosa ha petat» sinó **`No jobs were run`**, i la feina d'un dia —rècords,
  aire, aigua i l'acumulació de l'encert— simplement no es va fer. YAML prohibeix la clau
  repetida però gairebé cap analitzador hi diu res: es queden l'última en silenci. `ci.yml`
  comprovava els dos projectes de TypeScript, el lint, les proves i el build — **tot menys
  els fitxers que ho llancen tot**. Ara hi ha `npm run check:workflows`, el primer pas de
  tots: claus repetides, tabuladors, `npm run` que no existeixen i workflows sense feines.

- **El camp que fa sobreviure un error a la volta bona no va funcionar mai fora d'un
  portàtil.** `recordFreshness` arrossega `lastError` llegint l'entrada anterior **del
  disc**, i el comentari deia que no passava res perquè «el pitjor que pot passar és
  perdre el rastre d'un error vell». A GitHub Actions el disc arrenca **sempre** buit:
  no era el pitjor cas, era l'únic. És la tercera vegada que la mateixa trampa surt
  —ja hi havia `pullSnapshot()` i l'empremta del camp de pluja— i aquesta va passar
  desapercebuda perquè el codi **sí que existia** i en local funcionava.
  El que es veia des de fora és exactament el que fa una font que falla una vegada de
  cada cent: arriba el correu de «Run failed», deu minuts després la volta següent va
  bé i publica una entrada neta, i a `/estat` no queda res. La pàgina ja sabia
  ensenyar-ho —«últim ensopec el...»—; el que no arribava mai era la dada.
  Ara `syncState(source)` es porta **la pròpia** entrada del magatzem abans de començar.
  Només la seva: portar el registre sencer és el que feia que dos workers simultanis
  s'esborressin l'entrada l'un a l'altre. I si un worker deixa de passar-li el seu nom,
  això torna a no fer res **sense donar cap error**.

- **Un comptador de dies que s'incrementa és un doble recompte esperant el seu torn.** El
  registre d'encert acumula sumatoris, així que un dia puntuat dues vegades —un
  `workflow_dispatch` a mà damunt de l'horari, o unes quantes proves seguides— infla `n` i fa
  que aquell dia pesi el doble dins de la mitjana. No dona cap error. Es va veure perquè el
  comptador deia **set dies cobrint-ne quatre de calendari**. Ara es desa **la llista de dates
  puntuades**: la comprovació és una pertinença i el nombre de dies és la seva mida, i no hi ha
  cap manera d'incrementar-lo sense dir quin dia és.
- **La ventana horaria de la predicción son 120 horas, pero el horizonte son 14 días.** El resumen
  diario lo calcula el worker. Cualquier frase que hable del horizonte tiene que salir de
  `forecast.daily`: sacándola de `forecast.hourly` se afirma sobre catorce días habiendo mirado
  cinco. Pasó con la frase del desacuerdo entre modelos.
- **AEMET publica els avisos només en castellà i en anglès.** Els fitxers CAP de l'àrea 69
  porten dos blocs `<info>`, `es-ES` i `en-GB`, i cap més: no hi ha versió catalana per demanar.
  Per això la targeta d'avís **no fa servir el seu text**: el nivell, el fenomen, la zona,
  l'horari i el llindar venen com a codis i números, i amb això n'hi ha prou per escriure-la de
  zero. Les taules -10 fenòmens i 21 zones, tots dos conjunts tancats- són a
  `src/lib/warning-labels.ts`. El text oficial va plegat, etiquetat i en el seu idioma; traduir
  informació de seguretat no ho fem.
- **`warning.phenomenon` és el codi (`AT`, `PR`, `NE`), no un nom.** `/avisos` en va publicar
  «El més alt és de nivell groc per **at**». El nom en surt de `phenomenonName()`.
- **AEMET emet un fitxer CAP per dia i per zona.** Una onada de calor de tres dies arriba com
  tres avisos idèntics excepte la data, i la Vall de Boí ensenyava tres targetes seguides que
  calia comparar paraula per paraula. Els ajunta `groupWarnings()`, i **mai per menys que
  fenomen + nivell + zona**: si un dia puja a taronja, el taronja va a part. Dins del grup es
  conserva el llindar de cada dia.
- **Els noms de l'ACA porten l'etiqueta del tipus d'estació davant, i de vegades en porten
  dues.** Sis aforaments es diuen `Aforament - Qualitat - <lloc>`, i traient només la primera
  la fitxa de Malgrat ensenyava «Qualitat - Fogars de la Selva» sota «L'aforament més proper».
  Fes servir `gaugeName()`. I sis aforaments **són** a l'embassament més proper: repetir-ne el
  nom sota dos títols fa que sembli un error, i per això hi ha `sameSpot` a `WaterBlock`.
- **El motiu d'una bandera de platja el tecleja qui fa el comunicat.** La llista és tancada
  -`MEDUSES`, `Vent`, `Estat del mar`, `Qualitat de l'aigua`, `Altres`- però hi havia
  `MEDUSES` en majúscules i, en una platja, `Medusas` en castellà. Normalitza amb
  `flagReasonText()`.
- **El rètol d'endarreriment de `/estat` es mesura contra la data de la dada, no contra
  l'execució.** Una font que publica un cop al dia amb un límit de tres hores surt en roig
  sempre, també amb el worker acabat de passar — i un rètol que sempre està en roig deixa
  d'avisar de res. Va passar amb els rècords de la XEMA i amb els avisos de l'AEMET, que
  elabora el lot de fitxers CAP un o dos cops al dia. El límit ha de ser el cicle real de
  la font, no la cadència del worker.
  I va tornar a passar el 3 de novembre de 2026: `/estat` deia «4 de 13 fonts endarrerides»
  amb tots els workers en verd. Tres eren això mateix —l'aire de CAMS es data a les 00:00 del
  primer dia de la sèrie i tenia 18 h de marge (ara 40), els rècords en tenien 3 dies amb una
  font que en porta 2 de retard més el que trigui el worker (ara 4)— i el tercer, **una font de
  temporada**: les banderes de platja s'acaben a l'octubre. Fora de la temporada de
  socorristes (15 de juny – 15 de setembre) la frescor de `sea` és la de l'onatge, que es
  refresca a cada volta. La quarta, la XVPCA, sí que era la font aturada, i el vermell era bo.
  I el mateix dia, l'ACA: la lectura és de les 03:30 però el portal no la publica fins a les
  07:10 UTC, i el worker diari anava a les 06:00, així que sempre agafava la d'ahir i cada matí
  sortia vermella. **Abans de posar un límit, mireu quan publica la font** —a Socrata ho diu
  `:created_at`—, no de quina hora és la dada. `diari.yml` va ara a les 08:00 UTC.
- **En un ombrejat, el terreny pla no és negre al 40 %: és transparent.** Amb el sol a 45
  graus, un pla reflecteix `cos(45°) = 0,707`, no 1. Comptant l'ombra com «el que falta per
  arribar a 1», cada tessel·la plana sortia amb un alfa de 101 sobre 255 —mesurat al delta i a
  mar obert, uniforme— i tot el mapa hauria portat un vel fosc que tapava el color del terra i
  pintava el mar. Es compara contra el pla: per sota, ombra; per damunt, llum.
- **Un ombrejat no serveix on el terreny és pla, i mig país ho és.** El mapa d'un itinerari es
  va fer primer amb el relleu calculat del model d'altures, i a la Plana de Vic no dibuixava
  res: el traçat quedava flotant damunt del blanc. El que fa útil un mapa a qui camina són els
  camins, les carreteres, els rius i els noms — i això surt d'una cartografia, no d'un DEM. El
  fons és ara el **mapa base de l'ICGC**, que és CC BY i es pot desar i tornar a servir dient
  d'on ve. `scripts/14-basemap-tiles.ts`.
- **Les tessel·les del mapa base van en WebP i no en PNG.** L'ICGC les serveix en PNG de 512 px
  i entre 310 i 470 kB; en WebP de qualitat 80 es queden entre 36 i 66, vuit vegades menys, amb
  la mateixa resolució. Amb PNG, un mapa de dotze tessel·les serien quatre megues i mig.
- **La finestra i el zoom d'un mapa els calculen `fitBox()` i `tileWindow()`, i viuen a
  `mercator.ts` per una raó.** Els han de calcular **igual** el worker que baixa les imatges i
  la pàgina que les col·loca; amb dues còpies, el dia que una canviï el mapa surt amb forats i
  res no dona error. Els zooms i el sostre de tessel·les són constants als dos costats i el
  comentari de cada un remet a l'altre.
- **El relleu de `11-relief.ts` no serveix per a un mapa de detall.** És una sola imatge de 788
  × 1024 px per a tot el país, uns 400 m per píxel: retallant-ne el tros d'un itinerari de 26 km
  en surten noranta píxels. Per això hi ha `13-relief-tiles.ts`, que en fa tessel·les del zoom 9
  al 12 — i cada mapa tria el zoom on la seva finestra hi cap amb poques, perquè un GR de 400 km
  al zoom 12 en voldria tres mil per a un dibuix de set-cents píxels.
- **Els itineraris són d'OpenStreetMap i per tant **ODbL**, no CC-BY.** Ensenyar-los en una
  pàgina només demana atribució, però posar-los al feed de `/dades` en faria una base de dades
  derivada i xocaria amb el CC-BY que aquell feed promet. Es queden fora de l'API.
- **L'etiqueta `distance` d'OSM la tecleja qui mapa.** Hi havia cinc rutes seguides amb
  exactament «15.0 km», i en 26 dels 683 la geometria i l'etiqueta es separen més d'un 25 %. Es
  publica la calculada del traçat. El **desnivell acumulat**, en canvi, no es calcula: amb un
  model de 57 m sortiria curt sense que es notés, i només surt quan OSM el porta.
- **Una relació d'itinerari a OSM és un sac de vies sense ordre.** Per a la longitud dona
  igual —`lengthM()` només suma— però un perfil d'alçades és l'altura contra la distància
  **recorreguda**, i sense ordre aquella distància no vol dir res. `stitch()` les cus pels
  extrems i el perfil només es publica quan hi entra el 95 % de la longitud: 662 dels 683. El
  traçat, en canvi, es dibuixa via a via amb un `M` cadascuna, i per això no li cal cap ordre.
- **Una clau derivada es calcula un cop; qui la necessiti, la busca.** El slug d'un itinerari es
  desempata al final del worker —dues relacions amb el mateix nom hi porten l'`osmId`— i el bloc
  de la geometria el tornava a derivar pel seu compte. Hi ha dos «Camí de Sant Jaume»: el fitxer
  del de 232,9 km va sobreescriure el del de 3,6, la fitxa curta ensenyava el traçat del llarg i
  l'altra es quedava sense fitxer. Tot en verd. Ara la geometria va per `osmId` i el worker
  **llança** si algun itinerari es queda sense fitxer o si dos en comparteixen un.
- **La distància d'un perfil s'acumula sobre tot el traçat, no de mostra a mostra.** Sumant
  només entre punts de mostreig, cada revolt entremig es perd: l'Anella Verda de Vic, de 26,2
  km, sortia amb un perfil que s'acabava als 23,5. Un eix que no arriba on diu el titular fa
  dubtar dels dos números.
- **Els enllaços que se'n van del web passen per `<External>`.** Porta `target="_blank"` i
  `rel="nofollow noopener noreferrer"`, i ho diu amb un símbol. Escrivint-los a mà se'n va
  oblidar un: la fitxa d'un itinerari obria la pàgina de l'ajuntament damunt del web.
- **El filtre d'àrea d'Overpass agafa el que *passa* pel territori.** Entraven etapes de la
  Haute Randonnée Pyrénéenne amb un 3 % dins de Catalunya. Es demana la meitat com a mínim,
  mesurada amb els mateixos punts de mostreig que donen la cota.
- **El model d'elevació dona cotes negatives a la vora del mar.** És el soroll d'interpolar
  entre el terreny i la batimetria: `−4 m` en un camí de la costa. La cota mínima es limita a
  zero, i el `createDem()` de `scripts/lib/dem.ts` descarta el que baixa de −100.
- **El `limit` de l'API d'FGC té el sostre a cent, i el catàleg també pot arribar curt sense
  motiu.** `pistes-desqui` en té 181 i torna cent amb el `total_count` en un racó; i el 3 de
  setembre de 2026 el de càmeres —trenta files, que hi caben— va tornar una resposta parcial i
  el worker va publicar **quinze càmeres de vint-i-quatre en verd**, amb la Molina sencera fora
  del web. Fes servir `allRecords()` de `scripts/lib/fgc.ts`, que compara amb el `total_count`
  i llança: un catàleg incomplet és pitjor que la instantània anterior, que era sencera.
- **`facility_type_literals_ca` de les pistes porta el literal en català a 104 files i la clau
  de l'enumerat —`ski_slope`— a les altres 26.** Filtrant per «Pista», Vallter es quedava amb
  una pista de catorze.
- **El `last_update` de l'estat de les estacions diu `+00:00` i és hora local de Madrid.** Es va
  veure perquè un comunicat de les 09:13 «+00:00» quedava mitja hora al futur. Llegit com a UTC,
  tot comunicat sembla dues hores més fresc del que és. El worker el reinterpreta i comprova que
  cap no quedi al futur, que és l'única direcció on l'error es veu.
- **Un run en vermell és un correu, i només n'ha de sortir quan la dada ja és vella.** (5
  d'octubre de 2026.) Aquell dia van arribar set «Run failed» en una tarda —el portal de la
  Generalitat tornant `HTTP 500` i una incidència de GitHub sense màquines— i deu minuts després
  tot anava bé. Ara `reportFailure()` (a `scripts/lib/store.ts`) surt **en verd** mentre la dada
  publicada estigui dins del seu `stalenessLimitMin` —el mateix límit, comptat igual, que posa
  `/estat` en vermell—, i l'error queda a `/estat` com a «últim ensopec». Quan caduca, surt en
  vermell **un cop**: es desa `alertedAt` i no es torna a avisar fins que la font hagi anat bé
  entremig o passin 24 hores. Si no se sap de quan és la dada, vermell.
  El que **no** es pot evitar: quan GitHub no dona màquina («The job was not acquired by
  Runner»), el nostre codi ni arrenca i el run surt vermell igualment. I les màquines van
  fixades a `ubuntu-24.04` i no a `ubuntu-latest`, que el 19 d'octubre de 2026 passa a Ubuntu
  26: un canvi de sistema s'ha de provar a posta, no trobar-se'l un matí amb tots els workers
  en vermell.
- **`is_open` i `open_status` d'FGC es poden contradir, i una estació no pot aturar les
  altres cinc.** El 4 d'octubre de 2026 Vall de Núria va sortir tot el dia amb `is_open=1` i
  `open_status="closed"`. El worker llançava davant de qualsevol contradicció, així que hi va
  haver 29 execucions en vermell —un correu cada hora— i **cap** estació es va actualitzar en
  vint-i-quatre hores. Ara aquella estació surt «Sense confirmar» (no compta com a oberta) i
  la resta es publica. Llançar és per quan el que es publicaria seria fals per a tothom, com
  els comunicats que quedarien al futur si FGC canviés de conveni horari.
- **D'`FGC meteo-tim` no es publica ni la pressió ni la velocitat del vent, i és a posta.** La
  pressió ve reduïda al nivell del mar —per tant no diu res que la XEMA no digui millor— i una
  de les nou dona 1.056,6 hPa, que no existeix. El `VentActual` de Boí Taüll va estar clavat a
  16,1 mitja hora **sent més gran que el seu propi màxim**, i cap fitxer declara la unitat.
- **El risc d'allaus d'FGC no es publica mai.** El camp hi és i el comunicat d'Espot del 8
  d'abril seguia dient «3 - Marcat» cinc mesos després. Un risc d'allaus caducat no és una dada
  endarrerida: és perillosa. El butlletí oficial és el de l'ICGC amb el Meteocat, i s'hi enllaça.
- **Una càmera pot portar mesos aturada servint el mateix fotograma amb un 200.** És la
  trampa de la bandera de platja una altra vegada: cinc de les vint-i-quatre de FGC ho estaven,
  una des del 10 d'abril, i totes amb `is_active: 1`. Cada imatge viatja amb la seva hora de
  captura i els llindars són a `src/lib/cameras.ts`: vigent < 90 min, s'ensenya < 6 h.
- **A Roundshot, `og:updated_time` és l'hora en què s'ha generat la pàgina**, no la de la
  fotografia — les dotze càmeres tornaven el mateix segon—, i el `Last-Modified` de la imatge
  **falta justament a les aturades**. L'hora bona és a la ruta del fitxer al qual redirigeix, i
  és **hora local de Madrid**. El worker ho verifica cada volta contra les que sí que porten
  capçalera: si algun dia passa a UTC, salta amb dues hores de diferència en comptes de datar
  malament les vint-i-quatre.
- **Una càmera i la seva estació d'esquí es creuen pel `business_unit`, no pel nom.** Els noms
  coincideixen als dos catàlegs d'FGC —«La Molina» i «La Molina»— i és aquesta coincidència la
  que es trencaria sense avisar: amb un «Molina» o un «La Molina - Alp» l'estació es quedaria
  sense càmeres i tot seguiria en verd. El camp és `bunitId` a totes dues bandes. I els dos
  camins que **conserven** la fitxa de la volta anterior l'han de tornar a derivar del catàleg,
  com ja fan amb el `slug`: la fitxa d'abans surt del fitxer publicat, que pot ser d'una versió
  sense el camp.
- **Un fitxer d'imatge amb nom fix vol dir escriptura a cada volta, i R2 cobra per operació.**
  El nom no pot portar l'instant a dins —vint-i-quatre fotogrames nous cada hora amb nom propi
  són 3,6 GB al mes contra un cupó de deu— així que va a la consulta de la URL (`?v=<captura>`).
  I si la foto no ha canviat des de la volta anterior, no es reescriu: és el mateix error que ja
  va costar 4.032 pujades diàries idèntiques al radar.
- **`sharp` rebutja de sèrie imatges que qualsevol navegador pinta.** Quatre de les
  vint-i-quatre càmeres porten escombraries abans d'un marcador JPEG i amb `failOn: 'warning'`
  —el valor per defecte— es queden fora. Va amb `failOn: 'truncated'`, que continua rebutjant un
  fitxer tallat per la meitat.
- **Un cercador que no troba res no dona cap error: dona una pàgina sencera amb zero
  resultats.** La comparació es feia amb `includes()`, i per tant «cala fosca» no trobava
  **Cala la Fosca** —hi ha un «la» pel mig— ni «sant cugat valles», **Sant Cugat del
  Vallès**. Qualsevol consulta a la qual li faltés una paraula del nom deia que allò no
  existia. Ara la comparació és per paraules i viu a `src/lib/search-match.ts`, que no
  importa res i té prova: `npm run test:search`.
- **Un resultat que porta a una pàgina de 229 files no és un resultat.** Les platges anaven
  totes a `/mar` i trobar-hi la que s'havia demanat tornava a ser feina del lector. Les
  files porten `id` —`p-` platges, `e-` embassaments i estacions de muntanya, `a-`
  aforaments— i el `:target` de `globals.css` fa que es vegi en arribar-hi.
- **Un mapa de MapLibre que es dibuixa perfectament pot no estar carregat mai, i la
  pàgina no se n'assabenta.** Tot el que va costar el mapa de `/mapa/interactiu` és
  d'aquesta mateixa família: cap error, cap execució en roig, i una cosa que sembla bé.
  Quatre trampes, per ordre de descobriment:
  **El worker.** MapLibre no analitza el GeoJSON al fil principal: ho fa en un worker, i
  en compon el nom del fitxer amb una cadena en temps d'execució
  (`'maplibre-gl-worker.mjs'`) resolta contra `import.meta.url`. Qualsevol empaquetador
  hi posa l'empremta del contingut al nom —Turbopack el deixa a
  `/_next/static/media/maplibre-gl-worker.1n8lzpjb93uvs.mjs`— i llavors aquella cadena
  demana un fitxer que no existeix. **Cap dels dos s'equivoca i el resultat no funciona.**
  El 404 el contesta Next amb HTML, i a la consola surt «Failed to load module script:
  non-JavaScript MIME type text/html», que no anomena ni MapLibre ni cap mapa. El mapa es
  dibuixa igualment —les tessel·les són ràsters i no passen pel worker— però el GeoJSON no
  arriba mai; i com que `style.loaded()` demana que **totes** les fonts estiguin
  carregades, l'esdeveniment `load` no es dispara mai i la pàgina es queda ensenyant el
  missatge d'espera damunt d'un mapa ja dibuixat. Es va trobar comparant
  `isSourceLoaded('base')`, que deia sí, amb `isSourceLoaded('comarques')`, que deia no.
  `scripts/16-maplibre-worker.ts` el copia a `public/` amb un nom estable i
  `setWorkerUrl()` l'hi apunta — i el copia **amb tot el que importa**, perquè
  `maplibre-gl-worker.mjs` comença amb un `from "./maplibre-gl-shared.mjs"` i copiant-ne
  només un es torna a caure exactament pel mateix lloc, amb el mateix missatge.
  **L'espai de color.** Les escales del lloc són OKLCH; a l'analitzador de colors de
  MapLibre no hi surt la paraula `oklch` ni una vegada. No es queixa: no pinta la capa.
  Es converteix amb `oklchToHex()`, i la comprovació és contra el navegador —onze colors
  pintats per Chrome en un `canvas` d'un píxel— i no contra la fórmula: `npm run
  test:colors`.
  **`to-color`.** `['get', 'c']` torna una cadena i `fill-color` vol un color. MapLibre
  accepta la capa, l'afegeix i la dibuixa —`queryRenderedFeatures` en tornava 969— amb el
  color buit. Es va trobar posant-hi un vermell fix: si amb una constant es pinta i amb
  l'expressió no, el que falla és l'expressió.
  **Les tessel·les que no hi eren.** `14-basemap-tiles.ts` baixava el que els 683
  itineraris travessen, no el país: faltaven totes les del zoom 6, 7 i 8, 3 del 9, 35 del
  10 i 206 de l'11. En un mapa que es pot moure **una tessel·la que falta no sembla un
  error: sembla el mapa**. I el sostre de zoom cap avall també importa: amb el mínim al 7,
  un telèfon de 375 px obria ensenyant només el mig del país sense poder-se'n allunyar,
  perquè Catalunya sencera hi cau al 6,3.
- **El vent amb partícules no va costar cap unitat de quota, i la meitat de la feina va
  ser fer-lo visible.** `wind_speed` i `wind_direction` ja són a `ESSENTIAL_HOURLY` i a
  `RICH_HOURLY`: els 3.190 punts ja les porten. I a l'anell del camp de pluja se n'hi van
  poder afegir dues sense pagar res, perquè `callWeight` fa `max(1, variables/10)` i amb
  aquell terra a 1 una variable i tres valen igual — **però l'empremta del tros desat
  ha de portar la llista de variables a dins**, o el dia que se n'hi afegeix una, el
  tros vell segueix valent i el voltant es queda sense la nova fins que la predicció es
  refresqui sola.
  El 29 de setembre de 2026 se'n va treure la pluja, quan el camp de pluja es va deixar
  de fer, i pel mateix terra **no es va estalviar res**: dues variables també valen 1 per
  punt, i el voltant segueix costant 129 unitats al dia. Com que la llista és a
  l'empremta, la primera volta sense pluja va tornar a demanar el voltant una vegada.
  **El voltant s'alinea amb la sèrie de dins per l'hora, no per la posició.** La seva sèrie
  comença les zero hores del dia en què es demana, i la de dins pot ser d'un altre dia.
  `windGrid` llegeix per posició, i el vent del voltant hi entrava així: el camp de pluja
  sí que el buscava per hora, i el de vent no, sense que es notés, perquè gairebé sempre
  comencen el mateix dia. Ara les sèries del voltant es tornen a escriure sobre les hores
  de dins abans d'entrar-hi. Comprovat amb un voltant desplaçat un dia: les hores que
  cobreix surten idèntiques, byte a byte, i les que no, en calma i amb avís.
  **La direcció no es pot interpolar, i el signe no es pot deduir.** Entre 350° i 10° la
  mitjana dona 180°: vent del sud exactament on bufa del nord. Es descompon en u i v
  abans d'interpolar. I la conversió —`u = −v·sinθ`, `v = −v·cosθ`, amb θ **d'on ve** el
  vent— es va escollir comprovant la **marinada**: a les quatre de la tarda, a Malgrat,
  Cambrils i Sant Feliu, la component cap al nord ha de sortir positiva. Amb el signe
  girat sortiria bufant mar endins una tarda de setembre i el mapa seguiria semblant un
  mapa. `npm run test:wind`.
  **El vent no es desplaça una hora i la pluja sí.** A Open-Meteo la pluja de l'hora `T`
  és la que va caure entre `T−1` i `T`, però la velocitat i la direcció són instantànies:
  `precedingHour` està posat a la pluja i a la ratxa, i no a aquestes dues. Desplaant-les
  «per coherència», el camp aniria una hora endavant de la pluja del mateix marc.
- **Una capa pròpia de MapLibre es pot dibuixar perfectament i no ensenyar res, i hi ha
  quatre maneres.** Les quatre van passar el mateix vespre, cap va donar un error, i el
  que les va separar va ser posar-hi **una creu fixa d'un cantó a l'altre del país amb
  l'alfa a 1**: si ni això surt, el que falla no és la geometria.
  **La matriu.** A la versió 6, `render(gl, options)` porta `modelViewProjectionMatrix` i
  `defaultProjectionData.mainMatrix`, i la que va amb coordenades de mercator 0–1 és **la
  segona**. Amb la primera es dibuixa fora de la pantalla, sense cap avís. (Passar-hi
  l'objecte sencer, en canvi, sí que es veu: `uniformMatrix4fv` es queixa que «no té un
  @@iterator».)
  **El VAO.** MapLibre deixa un objecte de vèrtexs seu enllaçat, així que
  `vertexAttribPointer` no configura els teus atributs: configura **els d'ell**. Cal
  crear-ne un de propi, enllaçar-lo i desenllaçar-lo.
  **El color.** Els camps de vent que tothom té al cap són blancs perquè van damunt d'un
  mapa negre. El nostre fons és la cartografia de l'ICGC, que és clara.
  **L'escala del moviment.** Avançant «tants minuts de rellotge per fotograma» —que sona
  més honest— un vent de tarda de setembre movia cada partícula un terç de píxel i el
  rastre sencer en feia dos: vint mil segments correctes i invisibles. Es compta en
  **píxels**, que a més arregla que la mateixa velocitat de terra surti disparada en
  ampliar. I el rang es comprimeix amb `velocitat^0,6`, perquè entre una calma d'1,5 m/s
  i una tramuntana de 25 no hi cap una sola constant: reescalant el vector —no girant-lo—
  les dues es veuen.

- **La geometria que va al navegador no és la mateixa que la del build.**
  `comarques.geojson` i `municipis.geojson` són graus —el que MapLibre menja— però pesen
  87 i 506 kB comprimits, i `comarques-map.json` ja està aprimat però està **projectat**,
  o sigui camins d'SVG en unitats d'un `viewBox`. `scripts/15-web-geometry.ts` fa l'únic
  pas que faltava: simplificar **en graus**, a 0,002° (uns 200 m), que al zoom 11 amb
  tessel·les de 512 píxels són set píxels de costa. Queden 34 i 144 kB. Els municipis van
  a part i només els baixa qui encén la capa de temperatura: una pàgina baixa el que
  ensenya.

- **Una variable CSS que no existeix no dona cap error: dona una declaració que el navegador
  s'empassa.** `var(--bg)` no estava definida enlloc i es feia servir en sis llocs. El que es
  veia al mapa interactiu és que el botó de la capa triada tenia **el text i el fons exactament
  del mateix color** —mesurat amb `getComputedStyle`: `lab(11.8 -1.7 -7.0)` als dos— o sigui una
  píndola negra amb la paraula «Pluja» a dins, invisible. A l'inspector no hi ha res a veure: la
  propietat, senzillament, no hi és. La bona és `--paper`. Ara `npm run test:colors` compara
  totes les `var(--…)` de `src/` amb les definides a `globals.css` i amb les que els components
  posen en línia —`--rcycle` és una d'aquestes—, i no compta les que surten dins d'un comentari,
  perquè mig projecte explica per què MapLibre no entén `var(--cap-orange)`.

- **Quatre avisos alhora al mateix poble és el cas normal, no l'excepció.** El 8 de setembre de
  2026, **3.548 de 4.048** ubicacions amb avís en tenien més d'un, i totes les targetes tenien el
  mateix pes: calia llegir-les per saber quina manava. Ara mana la de nivell més alt i la resta
  van a una línia desplegable.
  **El que no es fa és ensenyar només el més alt**, i això es va mesurar abans de decidir-ho: cap
  dels 34 avisos d'aquell dia en tapava cap altre. El nivell no és una escala d'importància
  general sinó la probabilitat i el llindar **d'aquell fenomen**, i a Barcelona el taronja eren
  40 mm en una hora i el groc 60 mm en dotze — dues coses que passen diferent i es preparen
  diferent. Se'n descarta un només quan no diu res de nou: mateix fenomen, **mateixa magnitud**,
  nivell més baix i hores completament dins de les de l'altre. Les quatre condicions hi han de
  ser, i la de la magnitud és la que ho salva tot. `npm run test:warnings`.
  Dos defectes que això va destapar i que es veien a la pàgina: **el llindar no deia en quant de
  temps s'acumula** —«Pluja 100 mm» i «Pluja 20 mm» semblaven el mateix avís repetit quan són 100
  mm en 12 h i 20 mm en 1 h— i **un llindar sense cap xifra és l'etiqueta repetida en castellà**,
  que feia que la targeta en català digués «Tempesta Tormentas» (i el feed, també).
  A `/avisos` no s'apila: allà els avisos són de llocs diferents i jerarquitzar-los seria dir una
  cosa que no és.

- **Els polígons de les zones d'avís hi eren i es llençaven.** El worker els feia servir per
  saber quins pobles toca cada avís i després es quedava només amb els noms de zona, així que el
  mapa que es pot moure no podia dibuixar-los. Són **21 zones i 912 punts en total** —contorns
  deliberadament bastos, que és el que ha de ser: la zona *és* la unitat de l'avís— i no canvien
  mai entre fitxers, comprovat. Van a `warnings-zones.json` i **no** dins de `warnings.json`,
  que és el que llegeixen les 4.293 fitxes de poble sense dibuixar-ne cap: la mateixa regla que
  parteix la predicció en 43 trossos. La clau és el **codi** (`692502`), no l'`areaDesc`: el nom
  és prosa en castellà i el dia que li canviïn un guionet, emparellar per nom deixaria la zona
  sense contorn sense donar cap error — el mapa sortiria sencer amb un tros menys pintat. El
  codi acabat en `C` és la franja costanera i **se solapa** amb la de terra a posta.

- **El cel del titular es calcula, i tota la feina és que digui el temps sense tapar el
  text.** El fons d'una fitxa surt de la nuvolositat, del codi de temps, dels mil·límetres de
  l'hora, de l'altura del sol en aquell punt i d'aquell dia, i de la fase de la lluna. És CSS i
  tres textures: **zero JavaScript**, que és la regla de les fitxes de lloc i aquí no hi ha
  excepció. El càlcul viu a `src/lib/sky.ts` i el dibuix a `LocationHero.tsx`.
  **El nom del temps no surt d'allà**: surt de `weather-codes.ts`, que és qui ja el diu a la
  taula i al resum del dia. El disseny original en portava una funció pròpia amb els seus
  llindars, i això hauria estat una segona descripció del mateix temps — el dia que algú en
  toqués un, el titular i la taula de sota haurien dit coses diferents de la mateixa hora.
  Quatre coses que van costar una volta cada una:
  **Una capa de núvol que no es veu s'ha de no existir, i amagar-la no n'hi ha prou.** Amb
  `opacity: 0` el navegador demana la imatge, això ja se sabia; el que no: amb `display: none`
  **al pare**, Chrome també la demana. Mesurat amb el registre de xarxa damunt d'un cel serè,
  les tres textures baixades i cap dibuixada — **149 kB** el dia que fa sol, que són la majoria.
  Ara la capa no es renderitza.
  **El contrast s'ha de mesurar on hi ha el text, i emparellat per alçada.** La primera versió
  de `test:sky` agafava la parada més clara del degradat i la posava sota la franja més
  transparent del vel: deia 1,83:1 per a una combinació que no existeix enlloc, perquè el cel
  s'aclareix cap avall i el vel s'enfosqueix cap avall justament per compensar-se. I la segona
  donava per fet que no hi havia text fins al 22 % de l'alçada, quan la ruta de navegació —dotze
  píxels, o sigui **text petit**— cau al 6 %. Ara es mesura des del 5 % i contra el pitjor núvol
  possible, que es pot saber: les tres textures arriben a **blanc pur amb alfa sencera**.
  **Apujar el vel sencer arregla el contrast i es carrega el cel.** Amb el vel pla a 0,54, els
  dotze estats posats de costat es veien igual de foscos: un migdia de juliol i un vespre de
  novembre plovent, iguals. Un fons que no distingeix el temps no serveix de res. El reforç va
  en un segon vel **en píxels i només a dalt**, perquè el text de dalt sempre és als mateixos
  píxels de dalt; en tant per cent, un titular més alt el faria caure en una franja més fluixa.
  `npm run cels` és el que ho va ensenyar, i per això existeix.
  I **tampoc pot ser una constant**: posat fix a 0,30, un migdia serè de 33 °C a Montblanc
  sortia dibuixat com un capvespre. El que amenaça el text de dalt no és el cel —el cel sol dona
  8:1— sinó les **textures de núvol**, que són clares i van justament per la part alta. Així que
  `scrimTop` es calcula amb la cobertura i el brillo d'aquell moment: un dia serè en porta
  **zero** i el cel es veu tal com es calcula. Es calibra a l'alçada del **text més amunt de
  tots**, que des que la barra del web va dins del titular són els seus enllaços i no la ruta de
  navegació — calibrat a la ruta, els enllaços queien a 3,84:1.

- **La màxima del dia no pot sortir només de la predicció.** Montblanc ensenyava «33,7°» amb
  «màx. 32°» just a sota: el model deia 32 i el termòmetre ja n'havia fet 33,7. Les dues xifres
  eren correctes i juntes es contradeien, que és el pitjor cas perquè no hi ha res per arreglar
  a cap de les dues. La màxima d'avui és, com a mínim, la que **ja s'ha fet**: es combina amb
  `current.todayMax`, que és l'agregat de l'estació des de mitjanit. Igual la mínima, cap avall.

- **Un límit de mesura dins d'una columna molt més ampla es llegeix com un error d'alineació.**
  Els paràgrafs porten un topall de 64 caràcters —a 18 px, **552 px**— i les targetes no en
  porten cap: dins dels 984 px de `main`, el text s'acabava a mig camí amb 432 px de blanc a la
  dreta al costat de blocs que arribaven fins al final. Cada bloc per separat estava bé i junts
  semblaven mal posats. La fitxa va ara en **una sola columna de 38 rem**, que és on la mesura
  del text hi cap sencera; els onze blocs que necessiten més amplada ja porten `scroll-x` i es
  desplacen, com ja feien al telèfon.

- **La barra del web va dins del titular, i qui ho decideix és CSS i no un estat compartit.**
  A les fitxes de lloc la capçalera se superposa al cel; ho connecta `body:has([data-hero])` a
  `globals.css`, perquè la capçalera viu al `layout` i la pàgina no li pot passar res. Es fa
  així per el que passa el dia que un navegador no entengui `:has()`: **no passa res** —la barra
  es queda blanca i a sobre, i la pàgina segueix sencera—. Amb un estat compartit, el mateix
  error deixaria la barra blanca amb el text blanc a sobre.
  L'espai que la barra deixa de ocupar el reserva el titular **amb un estil en línia i no amb
  una classe**: el valor és l'alçada d'una altra peça —92 px quan el cercador passa a la segona
  línia, en un telèfon de 375— i escrit com `pt-[92px]` sembla una tria d'espaiat que ningú no
  relacionarà amb la barra el dia que creixi.
  **El degradat porta `color-mix()` i per tant necessita un color pla a sota.** Si un navegador
  no l'entén, la declaració sencera queda invàlida, el fons desapareix i queda **text blanc
  damunt de blanc**. Amb un sòlid a sota, el pitjor cas és un cel d'un sol to.

- **El radi de les targetes es canvia al tema, no als cinquanta llocs que el fan servir.**
  El sistema del redisseny demana 14–16 px i Tailwind en porta 8 a `rounded-lg`. Es toca a
  `@theme inline` de `globals.css` —`--radius-md`, `--radius-lg`, `--radius-xl`— i amb això
  canvien totes alhora. Anant bloc per bloc n'hi hauria quatre que es quedarien enrere i ningú
  no ho veuria fins mesos després. El mateix amb la targeta: `.card` i `.card-title` i `.source`
  a `globals.css`, i `.card-block` quan a més li cal el marge de separació —**`.card` no en
  porta** perquè n'hi ha que viuen dins d'una graella, on un marge superior desquadra les files.

- **Una conversió d'unitats feta dues vegades dona un número que es pot llegir.** La portada
  nova ensenyava «Ratxa més forta · **180 km/h** · Monestir de Montserrat» una tarda de 37 °C.
  `rankings()` ja desa la ratxa en km/h —`describe(s, Math.round(msToKmh(v)))`— i la portada hi
  tornava a aplicar `msToKmh`: 50 × 3,6. Ni un error, ni una prova en roig, i un valor que
  existeix de veritat en un temporal. Si un valor ve d'una funció que ja el prepara per
  ensenyar-lo, **no se li torna a tocar la unitat**.

- **La portada d'un web del temps ha de dir quin temps fa.** Era un índex de seccions amb quatre
  comptadors de quantes pàgines hi ha: certs, i no el que ve a buscar ningú. Ara obre amb els
  extrems d'ara mateix —el més càlid, el més fred, la ratxa— cadascun **amb el seu lloc i
  enllaçat**, perquè la pregunta següent de qui llegeix «37,4 °C» és «on». Tot surt de
  `rankings()`, que ja s'havia baixat l'observació sencera per a `/ranquings`: ni una lectura
  nova ni una unitat de quota. I el `revalidate` baixa de 3.600 a 600, perquè ara la pàgina porta
  dades que envelleixen.

- **Al mòbil la barra són tres peces: el nom, el cercador i el menú.** Amb «El temps» i quatre
  enllaços i el cercador no cabien en una línia de 375 px: la fila passava a dues i el cercador
  quedava sol a la segona. Els enllaços viuen ara dins d'un desplegable que és un **`<details>`**
  i per tant l'obre el navegador — un desplegable amb estat de React hauria estat el segon
  component de client del projecte per a una llista de quatre enllaços que ja són al peu.

- **Vint-i-dues pàgines escrivien la mateixa capçalera a mà, i per tant amb números
  diferents.** El títol sortia en **quatre mides** —24, 30, 36 i 48 px segons la pàgina—, la
  mesura del text en **set** —de 60 a 70 caràcters— i la ruta de navegació estava copiada
  vint-i-una vegades. Cada pàgina per separat estava bé; el que es veia mirant-ne dues seguides
  és que el lloc estava fet a trossos.
  Ara hi ha tres classes a `globals.css` —`.crumbs`, `.page-title`, `.page-head`— més `.measure`
  per a qualsevol bloc de prosa, i `.card-title` per als **51 encapçalaments de secció** que
  anaven amb vuit combinacions diferents. El títol creix amb `clamp()` en comptes de saltar en un
  punt de ruptura.
  L'escombrada es va fer amb un script que **només toca les línies amb `<h2>`, `<h3>` o `<h4>`**:
  la mateixa classe en un `<p>` vol dir una altra cosa, i canviar-la seria canviar el que
  significa. I es va haver de repetir sencera perquè la primera passada va petar a mig camí —el
  servidor de desenvolupament tenia un fitxer bloquejat— i va deixar la meitat dels fitxers
  fets: un script d'escombrada ha de dir quants n'ha tocat, o no hi ha manera de saber si ha
  acabat.

- **L'amplada la posa `main` i les excepcions es marquen, no al revés.** Una sola columna de
  38 rem per a tot el web, i les poques pàgines que de veritat necessiten amplada —un mapa del
  país, una llista de dotze columnes— porten `data-wide` i recuperen els 64 rem. Ho connecta
  `body:has([data-wide]) > main`, per no haver de passar res del `layout` a cada pàgina. Si un
  navegador no entén `:has()`, el web sencer es queda a la columna estreta: estret però correcte
  i igual a tot arreu.

- **El camp de meduses porta diverses espècies separades per `;`.** Cada una és
  `espècie,abundància,talla`. Llegint només fins a la primera coma, a Castell-Platja d'Aro
  —que en reporta tres— sortia la inofensiva i **quedava amagada la que pica**. `parseJellyfish()`
  retorna la llista sencera, i una espècie que no consti a la taula es tracta com si piqués.

- **Cada bloc estava bé i la fitxa es contradeia.** El 29 de setembre de 2026, amb avisos
  taronja a mig país —que és justament quan la gent mira—, `npm run check:coherence` va
  trobar **75 contradiccions en 20 fitxes** de producció, i cap prova no n'havia vist cap,
  perquè les proves miren blocs i això surt de **juntar-ne dos**:
  **La sèrie diària va dos dies tard i el bloc de pluja comptava des d'allà.** Lilla deia
  «Pluja 24 h: 16,6 mm» a dalt i «Últim ruixat: fa més de 45 dies» a baix, de la mateixa
  estació; Esparreguera, 87,8 mm i «fa 11 dies». Els dos dies que falten ja els porta
  l'observació (`todayPrecip`, `yesterdayPrecip`) i `withMeasuredRain()` els enganxa. El dia
  d'«avui» és el de l'agregat —`aggregatesDay`, la data de la instantània—, no el del
  rellotge: passada la mitjanit, el rellotge posaria la pluja d'ahir a avui.
  **L'adjectiu d'intensitat del model no va sota un avís.** Malgrat deia «Pluja feble» i
  «sempre feble» sota un taronja de 150 mm en dotze hores amb el radar en vermell. Un model
  no resol la tempesta que cau en una vall i no a la del costat; amb avís, la frase diu els
  mil·límetres del model i que hi ha avís, i el cel del titular diu «Pluja», no «Pluja
  feble». La regla és a `narrative.ts` i té prova.
  **Les preposicions escrites a mà.** «a el Perelló», «de els Hostalets», «del ESE», «Dins
  de Conca de Barberà» — i una que encara no havia sortit i hauria sortit l'1 d'octubre a
  les 4.250 fitxes: `de ${monthName}` feia «dies de octubre». Topònims amb `deName()` i
  `aName()`, comarques amb `deComarca()`, mesos amb `monthOf()`, rumbs amb
  `fromDirection()`. El comprovador busca aquestes formes a l'HTML servit.

- **El redisseny «Cel» (29 de setembre de 2026): un sol tema, i és fosc.** Tot el web porta el
  color del cel —blau de nit, targetes de vidre— i ja no hi ha tema clar. Les variables de
  `:root` a `globals.css` són les de sempre (`--paper`, `--ink`, `--line`…) amb valors nous, així
  que els components que ja les llegien no s'han tocat. Els colors CAP dels avisos **no s'hi
  mouen**: `test:colors` els compara amb `scales.ts` i falla si algú els «adapta» al tema.
  La marca és **tempscat** (`Logo.tsx`, `src/app/icon.svg`), la lletra Inter servida pel mateix
  web amb `next/font`, i les icones del temps són **Meteocons** (MIT, a `public/icons/w` i
  `w-anim`): `<img>` estàtiques, zero JavaScript, i l'animada només per a qui no demana moviment
  reduït.
  La fitxa són ara tres peces: el cel del lloc **a tota l'amplada** (`.hero-bleed`, que surt de
  `main` amb `calc(50% - 50vw)` i per això el `body` porta `overflow-x: clip`); dues columnes
  amb el resum, les 24 hores (`HourStrip`), els 14 dies (`DailyList`) i les rajoles del detall
  (`DetailTiles`); i els blocs plegats. Quatre coses que no són evidents:
  **El primer bloc després del cel hi puja a sobre** amb `[data-hero] + *` i un marge negatiu:
  si hi ha avisos és la franja d'avisos, i si no, la graella. No ho posis a la graella.
  **«El temps a» i el nom van dins del mateix `h1`, i la preposició porta l'article.** Escrit
  «El temps a» damunt de «els Albans i Cal Xeret», es llegia «El temps a els Albans» — el
  comprovador ho va trobar el primer dia. `aNameParts()` a `format.ts` parteix «als» i «Albans i
  Cal Xeret».
  **La 1 és l'única hora en singular.** El Prat deia «fins demà a les 1 h». Les hores en punt
  amb article surten de `theHour()`, i `check:coherence` busca «les 1 h» a l'HTML servit.
  **Canviar el marcatge d'una fitxa vol dir revisar `check-coherence.ts`.** Les seves regles
  busquen frases concretes —«Pluja 24 h», «· màx.», «Pressió 1.019 hPa»— i **una regla que
  deixa de casar no falla: calla**. Amb el redisseny en van deixar de casar quatre, i el
  comprovador hauria donat verd sense mirar res.

- **Un avís vigent i pluja del model a unes altres hores.** Amb un groc per pluja fins a les
  22 h, l'Albagés deia «Plugim demà de les 16 a les 18 h […]: no arriba a mullar el terra» i res
  de l'avís: el model només veia pluja l'endemà, fora de la finestra de l'avís, i la frase de
  pluja no se n'assabentava. Ara `narrative.ts` diu primer l'avís —«tot i que aquí el model no
  hi preveu pluja en aquestes hores»— i la pluja del model després, en mil·límetres i sense
  adjectiu. I «no arriba a mullar el terra» ja només surt per sota d'1 mm en tot el tram: vuit
  hores de 0,3 mm són 2,7 mm, i això mulla.

- **Les classes de `globals.css` viuen a `@layer components`, i ha de seguir sent així.** Una
  regla sense capa guanya **qualsevol** utilitat de Tailwind —que viu a `@layer utilities`—, així
  que `class="card p-0"` deixava el relleu de `.card` i `class="stat-grid mt-6"` el marge a zero.
  Quatre agents que van redissenyar pàgines en paral·lel ho van topar cadascun pel seu compte i
  ho van resoldre amb `p-0!` i estils en línia. Fora de la capa, al final del fitxer, hi ha
  només el que **ha** de guanyar a una utilitat: l'amplada de `main` i el titular del cel, que
  treu el `py-8` del layout. Si afegeixes una classe, va dins de la capa.

- **Les pàgines de secció es fan amb `PageHero`** (`src/components/PageHero.tsx`): la ruta, el
  títol, una entradilla que contesta, les xifres (`stats`, que accepta `false` per a les que no
  hi són) i el mapa a `aside`. La ruta és **la mateixa llista** que es passa a `breadcrumbLd()`.
  Cada bloc va en una `.card` dins d'una `<Section>`, i la prosa llarga, en un `Fold` al final.
  La pàgina de comarca és la més curta de llegir com a referència.

- **Un mapa de punts al costat del títol es dibuixa a escala 0,44.** El contorn fa 1.000
  unitats i la columna de l'`aside`, uns 440 px: els números de dins dels cercles feien 6,6 px
  i els noms, 5,7. `PointsMap` porta `scale` —2 a la columna del costat— que multiplica radis,
  lletra, desplaçaments i la separació entre rètols. Qualsevol mapa nou que vagi petit l'ha de
  portar.

- **El vent del mapa del radar és el d'ara, no una sèrie.** Des que la barra és només radar,
  cap hora del vent coincidia amb un marc i el botó «Vent» no sortia —sense cap error—. La
  pàgina li passa **una sola hora**, la més propera a l'últim marc del radar, i cap si és a més
  de 90 minuts, i el rètol diu aquella hora.

- **ISR serveix primer la còpia vella, i en un web de milers de pàgines això és gairebé
  sempre.** La fitxa d'una ciutat ensenyava la temperatura de feia hores i **el cel de feia
  hores** —la nit dibuixada a mig matí—, i en recarregar sortia la bona: és exactament el que fa
  `stale-while-revalidate`, i a ISR no se li pot dir «si és més vella que això, espera't». Des
  del 2 d'octubre de 2026 totes les pàgines amb dades d'ara porten `dynamic = 'force-dynamic'`
  i el CDN de Vercel les guarda **cinc minuts** amb `Vercel-CDN-Cache-Control: max-age=300`,
  sense `stale-while-revalidate`: passats els cinc minuts no se serveix la vella, es torna a
  generar. La llista és `LIVE_PAGES` a `next.config.ts`. **Una pàgina nova amb dades d'ara va
  als dos llocs**: amb només la capçalera, ISR segueix manant; amb només el `force-dynamic`, es
  genera a cada visita sense cap memòria. I el termini de memòria de l'observació
  (`cache-store.ts`) baixa de cinc minuts a dos, perquè no se sumi al del CDN.

- **El cel del titular es dibuixava negre amb claror de sobres, per tres raons alhora.**
  (1 d'octubre de 2026.) **L'altura del sol no era la de veritat**: el dia es repartia en una
  fracció entre la sortida i la posta, i en pondre's el sol la llum queia a zero de cop, sense
  crepuscle. Ara `sunAltitude()` la calcula en graus —també sota l'horitzó— a partir de la
  sortida, la posta i la latitud, i el cel i la claror surten de taules per altura: civil fins
  a −6°, nàutic fins a −12°, nit a −18°. **La claror dels núvols es restava**
  (`0,26 − 0,34·nuvolositat`) i amb poc sol donava negatiu, o sigui negre: ara es multiplica
  pel gruix del núvol i té un terra, perquè un cel tapat no és negre ni de nit. I **el vel de
  contrast era una constant** —del 22 al 74 % d'opacitat a totes les hores—, que tapava una
  nit serena igual que un migdia: ara `contrastVeil` porta, a cada alçada, només l'opacitat que
  cal perquè el text blanc passi de 4,5:1 damunt del pitjor que hi pugui haver al darrere.
  `scrimTop` ja no existeix. A més, el cel es dibuixa amb **l'hora del rellotge amb minuts**
  (`localClockHour()`), no amb l'hora en punt de la predicció: a les 19.55 dibuixava les 19.00.
  El que no es pot canviar: darrere del text el cel no pot ser més clar que un gris mitjà, i
  per això un dia tapat és de color plom i no blanc. `npm run test:sky` ho mesura tot, i
  `npm run cels` ensenya els divuit estats de costat.
  I l'endemà, la segona meitat: **tapat no vol dir gris**. Amb les textures neutres i el vel
  sense croma, un cel cobert de dia sortia de color ciment, «sense ni un bri de blau». L'ombra
  d'un núvol la il·lumina el cel i tira a blau, el cel que es veu a través d'una capa de núvols
  segueix sent blau, i l'horitzó és més clar que el zenit. Ara el vel de nuvolositat és blau
  plom i no tapa del tot, la capa tancada deixa juntes, i les textures porten un to blavós de
  dia.

- **Una textura de mida fixa en píxels no és el mateix cel al mòbil.** (3 d'octubre de 2026.)
  Els núvols eren de 900 i 1.900 px d'ample i cada textura té **un sol forat**: en un telèfon
  de 375 es veia un tros de banc de núvols continu, sense cel, ni sol ni lluna, i sense que es
  notés que es movia fins que, al cap d'un minut, passava el forat. Ara la mida va en una
  variable (`.cel-drift` a `globals.css`), és la meitat sota 640 px, i el primer fotograma
  posa el forat de cada capa on es dibuixa el sol o la lluna (`--g`, mesurat sobre l'alfa de
  cada fitxer; `--x`, que el titular calcula de `bodyLeft`). **Si canvies una textura, torna a
  mesurar `--g`**: amb un forat que no és on diu, el cel tornarà a començar tapat i res no
  fallarà.
  Dues coses més que van sortir alhora: la lluna anava **sota les tres capes de núvols** i
  amb quatre núvols ja no es veia —ara va damunt dels filaments—, i **el vel de contrast era
  gairebé negre**, així que de dia, que n'ha de portar més de la meitat, el cel quedava de
  color pissarra. Ara el color del vel depèn del cel: blau de dia, fosc amb poca llum, apagat
  amb pluja. `test:sky` el llegeix de cada cel — tenir-lo copiat a la prova va fer que, en
  canviar-lo, la prova donés **«Infinity:1» en verd** sense haver mesurat res.
  I per mirar-ho: el panell del navegador d'aquest entorn té el moviment reduït activat i no
  pinta fotogrames, així que la deriva no es veu en viu. Es comprova movent `currentTime`
  de l'animació a mà i llegint `background-position`.

- **La sensació tèrmica només surt quan diu un número diferent, i això ho ha demanat
  l'usuari.** Al redisseny es va perdre la fila fixa de «Sensació» —la llista de lectures va
  passar a rajoles— i en tornar-la es va posar sempre a la vista; la resposta va ser que, si
  és la mateixa que la temperatura, no cal. La regla, als dos llocs on surt (`LocationHero` i
  `DetailTiles`): es compara **arrodonida**, que és com s'escriu, i si coincideix no hi ha ni
  frase ni rajola. `apparentTemperature()` només se separa de la temperatura amb calor humida
  o amb fred i vent, així que la majoria de dies no surt, i no és cap error.

- **La política de privadesa diu «cap galeta», i ha de seguir sent veritat.** `/privacitat`
  (4 d'octubre de 2026) afirma que el lloc no posa galetes, no fa servir `localStorage`, no
  té analítica i que el navegador no demana res a cap tercer — comprovat contra producció:
  cap `Set-Cookie`. Per això no hi ha bàner. **El dia que entri qualsevol d'aquestes coses**
  —una analítica, una font de Google, el `localStorage` del tauler— la pàgina s'ha de
  canviar en el mateix PR, i potser cal un bàner. El titular i el correu són a
  `src/lib/owner.ts`, que llegeixen `/avis-legal` i `/privacitat`.
  I el repositori **segueix sent públic, sense enlaç des del web**: la ingesta gasta uns
  450 minuts d'Actions al dia (mesurat el 4 d'octubre), que en un repositori públic són
  gratis i en un de privat superarien de molt els 2.000 del mes.

- **La imatge per compartir no porta cap número d'ara, i és a posta.** (5 d'octubre de
  2026.) WhatsApp i les xarxes desen la imatge el primer cop i la tornen a ensenyar durant
  dies: un «23°» sortiria a les tres de la matinada sense hora ni estació. Porta el nom, la
  comarca i l'altitud (`src/lib/og.tsx`, i un `opengraph-image.tsx` a l'arrel, a la comarca, al
  municipi i al nucli — **el nucli necessita el seu**, o heretaria el del municipi i Lilla es
  compartiria amb el nom de Montblanc). Satori no entén OKLCH ni WOFF2: els colors van en hex
  i la lletra, en WOFF a `assets/fonts/`, que `outputFileTracingIncludes` fa viatjar.
  El manifest (`manifest.ts`) deixa afegir el web a la pantalla d'inici **sense service
  worker**: tot el que s'ensenya és d'ara i no hi ha res a desar.

- **El rètol del text de l'AEMET és «Text oficial de l'AEMET», sense dir-ne l'idioma.** També
  demanat per l'usuari. Surt a tres llocs —la targeta (`WarningBanner`), el feed Atom i el
  calendari (`syndication.ts`)— i el text desplegat segueix portant `lang="es"`, que és per
  als lectors de pantalla i no es veu.


<!-- BEGIN:nextjs-agent-rules -->

- **Una font de tessel·les amb `minzoom` no es dibuixa per sota d'aquell zoom, i no dona cap
  error.** (6 d'octubre de 2026.) El radar només existeix al zoom 7, i al mapa que es mou anava
  declarat com a font `raster` amb `minzoom: 7`. Un telèfon obre Catalunya sencera al 6,3: el
  mapa sortia sense pluja fins que s'hi feia zoom, i semblava espatllat. Ara cada tessel·la és
  una font `image` amb els quatre cantons en graus (`tileCorners()` a `RadarMap.tsx`), que es
  dibuixa a qualsevol zoom.
- **Un element que el servidor passa per props a un component de client hi arriba sense
  validar.** Els peus del radar i la imatge sense JavaScript són elements que escriu la pàgina
  i pinta `RadarMap`: React avisava «Each child in a list should have a unique "key" prop»
  sense que hi hagués cap llista. Porten `key`, i un fragment `<>…</>` en aquesta posició
  arriba com una llista: va dins d'un element.
- **Un web fosc que no diu que és fosc el torna a enfosquir el navegador.** (9 d'octubre de
  2026.) En un Android amb Chrome, el mapa de la portada i el radar no sortien i a l'altre mòbil
  sí: Chrome amb el tema fosc i «enfosquir els llocs web» —de sèrie en molts telèfons—
  enfosqueix pel seu compte les pàgines que no declaren `color-scheme`. El que ja era fosc es
  veia igual; els colors clars dels mapes quedaven apagats damunt del blau. Ara `:root` porta
  `color-scheme: dark` i el `viewport` de `layout.tsx`, `colorScheme: 'dark'`. I el radar
  pregunta si hi ha WebGL2 abans de carregar MapLibre: si no n'hi ha, ho diu i deixa l'última
  imatge del servidor.

- **Un termòmetre espatllat va directe al primer lloc dels rànquings.** (10 d'octubre de 2026.)
  El 6 d'octubre, a les 17:30 i les 18:30 UTC, Alguaire (371 m) va marcar 1,3 i 0,5 °C entre un
  22 i un 17, i `/ranquings` el va posar com «el més fred d'ara» —per sota de les estacions de
  més de 2.400 m—, i la fitxa de la Saira, que en depèn, també. La llista d'extrems és justament
  on va a parar una lectura dolenta. Ara el worker d'observació passa cada temperatura (la d'ara
  i els quatre extrems d'avui i d'ahir) per `suspectTemperatures()`: es compara amb la mediana
  de les estacions a menys de 40 km **i a menys de 250 m de cota**, i si se'n separa més de 12 °C
  es descarta. La cota és el que la fa segura: corregint pel gradient, el fons d'una vall amb
  inversió semblaria un error al costat dels cims. Una clotada de fred fa sis o vuit graus, no
  dotze; mesurat una nit qualsevol, la diferència més gran va ser de 6,7. `npm run test:qc` té
  més casos dels que no s'han de tocar que dels que sí.
- **Les pàgines de secció segueixen el patró de `/mar`** (9 i 10 d'octubre de 2026): una
  entradilla que contesta, les xifres, el mapa a `aside` també al mòbil, un cercador
  `<form method="get">` que torna a la mateixa pàgina amb `?q=` (i `<datalist>` per als
  suggeriments), unes píndoles `.chips` que són àncores als grups, i targetes o files agrupades
  per zona en comptes d'una taula ampla. Fet a totes les de secció; les zones són a
  `src/lib/zones.ts` (els vuit àmbits del Pla territorial i les serralades). Llegir `searchParams` fa dinàmica
  la pàgina, i per això `/senderisme/rutes` és a `LIVE_PAGES` encara que no tingui dades d'ara.
  `ListFilter` (el filtre plegat de píndoles) es va retirar el 10 d'octubre: ja no el feia servir ningú.

- **«On sóc» va del municipi al nucli, i la coordenada no surt mai en una adreça.** (11
  d'octubre de 2026.) El botó de la fletxa del cercador (`SiteSearch.tsx`) demana la ubicació,
  l'arrodoneix a dos decimals i l'envia en el **cos** d'un POST a `/api/aprop`: una adreça amb
  `?lat=&lon=` quedaria als registres del CDN i a l'historial, i `/privacitat` diu que no es desa
  cap dada. `nearestPlace()` (`src/lib/nearby.ts`) mira primer dins de quin municipi cau el punt
  —amb el contorn simplificat de `geo/web/municipis.json`— i després el nucli publicat més proper
  d'aquell municipi: buscant només el punt més proper, l'Eixample sortia a l'Hospitalet. Fora de
  tot municipi, només a menys de 5 km (la platja, que el contorn simplificat retalla); més enllà,
  «sou fora de Catalunya». El botó no es pinta al servidor —sense JavaScript no faria res—, i al
  mapa del radar hi ha el `GeolocateControl` de MapLibre, que pinta el punt sense enviar-lo
  enlloc. Vallvidrera surt a «Barcelona», a 7 km: és el que arreglarien els barris.

- **Els barris de les ciutats: fitxa només si hi fa un altre temps.** (12 d'octubre de 2026.)
  Barcelona, Terrassa o Badalona són una sola entitat al Nomenclàtor, i la fitxa es calcula a la
  cota del centre. `scripts/17-barris.ts` baixa els barris de Barcelona d'Open Data BCN (CC BY
  4.0) i els de la resta de ciutats de més de 40.000 habitants d'OpenStreetMap (`admin_level`
  10, o 9; **ODbL**), i en treu l'altitud com a **mediana** del model d'elevació dins del contorn.
  `07-build-territory.ts` dona fitxa a un barri si és **150 m o més per sobre del centre**, o
  **100 m o més i el mesura una altra estació** que la ciutat: sense estació pròpia, a 100 m
  només hi hauria la mateixa lectura corregida 0,65 °C, i això és una pàgina repetida. En surten
  14: 12 a Barcelona, Canyet (Badalona) i els Caus-els Pinetons (Terrassa). Sabadell, Girona,
  Manresa o Santa Coloma no en tenen cap prou diferent del centre. Van a
  `/<comarca>/<ciutat>/<barri>`, com un nucli, amb el nivell `barri`. Coses que no són evidents:
  **no creen punts de predicció** —fan servir el de la ciutat, corregit per l'altitud—, perquè un
  punt nou és quota i el més proper de la comarca podia ser el d'una altra ciutat; **s'afegeixen
  després de tots els altres llocs**, així que cap identificador de punt existent es mou; **«On
  sóc» hi porta per contorn**, no per distància (amb la distància, Gràcia sortia a la Salut); i
  **els d'OSM no surten a `/api/lloc`**, que promet CC BY: la fitxa els ensenya dient d'on
  surten. Tots els barris, amb fitxa o sense, són a `barris.json` perquè el cercador els trobi.
- **Si l'estació no és la més propera, la fitxa diu per què.** (12 d'octubre de 2026.) La tria
  pesa distància i desnivell, i 782 de 4.264 llocs acaben amb una estació més llunyana però de
  cota semblant. El build desa la més propera (`stationRef.nearest`) i, mirant el model
  d'elevació al zoom 10 sobre la línia, si entremig hi ha una serra 100 m per sobre de tots dos
  (`stationRef.ridgeM`): 382 casos, com Horta amb Sant Cugat a l'altra banda de Collserola. De
  passada es va trobar que **la frase del desnivell anava al revés** a totes les fitxes: Calders,
  a 548 m, deia que l'estació d'Artés, a 287, era «261 m més amunt». `dAltM` és lloc menys
  estació; positiu vol dir que l'estació és **més avall**.
- **Un forat de la sèrie diària de la XEMA no el veia ningú.** (3 de novembre de 2026.) Del 25
  al 28 d'octubre el conjunt `7bvh-jvq2` té 1, 0, 0 i 5 estacions de 188. El worker torna a
  demanar 400 dies cada vegada, així que és un forat de la font i no nostre; les fitxes ja ho
  deien estació per estació («té dada de N dels últims quinze dies») però ni `/estat` ni
  `check:coherence` ho veien. Ara `networkGaps()` a `xema-history.ts` compta estacions per dia
  als 40 dies anteriors al més recent —el més recent no, que sempre arriba a mitges— i marca els
  que no arriben a la meitat de la mediana. Va a `gaps` del registre de frescor i `/estat` ho
  diu sota la font. Una volta que falla conserva els forats de l'anterior, com la data.
- **La pàgina de comarca porta predicció, de sis municipis com a molt.** Els cinc més poblats i,
  si queda fora i és 300 m o més per sobre, el més alt: una mitjana de la comarca barrejaria
  Bellver amb la Molina. Quatre dies, amb `withObservedToday` com a la fitxa, i amb
  `forecastFor` sense límit d'hores: amb 48, els punts del nivell B només en tenien dos.

- **La temperatura d'ara de les fitxes ja no és la lectura d'una estació: és el model corregit
  amb les estacions.** (4 de novembre de 2026.) `worker:compare` (`scripts/workers/temperature-compare.ts`)
  fa veure, per a cada estació i cada hora d'ahir, que l'estació no hi és, i compara la xifra
  d'una fitxa i la de cada model —de l'API de predicció **històrica** d'Open-Meteo, amb
  `elevation=` la cota de l'estació— amb el que ha mesurat. Google o Apple no es poden mesurar
  (no publiquen què deien ahir); `best_match` és el més semblant a una aplicació genèrica.
  **La primera versió es va equivocar a favor nostre**: comparava la veïna i l'estació a la
  mateixa hora, i la fitxa té la lectura amb 45–65 minuts de retard. Amb el retard, el mètode
  d'aleshores —la veïna triada pel build, corregida amb el gradient fix— feia **1,38 °C**,
  pitjor que AROME (1,13) i que `best_match` (1,18): una lectura d'una hora, el racó d'una
  sola estació, i un gradient que les nits d'inversió va al revés.
  Ara és una **interpolació òptima de residus** (`src/lib/now-temperature.ts`, el mateix
  càlcul al worker, a la comparativa i a la pàgina): el model al punt més la mitjana ponderada
  de lectura − model a les estacions del voltant (15 km, 150 m, ε 0,1). El residu de l'hora
  de la lectura se suma al model d'ara, i així el retard deixa de fer mal. Ajustat amb els
  dies senars i avaluat amb els parells, i després els 28 dies sencers: **0,99 °C** on el punt
  només té `best_match` (nivells B i C) i **0,89** on en té tres (A), contra 1,15 d'AROME i
  1,23 de `best_match`. Encerta més que el millor model a 123 de 184 estacions. Entre 800 i
  1.500 m queda a 1,31 contra 1,26 d'AROME: és on hi ha marge.
  Quatre coses que no són evidents:
  **El model del lloc i el de les estacions han de ser de la mateixa execució.** Simulat amb
  l'API d'execucions anteriors: tot d'un dia abans, 1,01; tot fresc, 0,99; el lloc d'un dia
  abans amb les estacions fresques, **1,12**. Per això el model a les estacions
  (`forecast/estacions`, tres models, `elevation=`) el demana el **worker de predicció** als
  refrescos del nivell A —189 unitats cada un, 378 al dia— i se'n guarden tres: per a cada
  nivell es fa servir la que es va demanar més a prop de quan es va refrescar.
  **El residu s'ha de calcular amb el model a l'estació, no amb el punt de predicció més
  proper.** Fent-ho amb el punt, que pot ser a 14 km i a una altra cota, la muntanya queda
  pitjor que AROME. Els llocs, en canvi, són al seu punt (mediana 0 km i 0 m).
  **Ho calcula el worker d'observació, cada deu minuts, per als 3.190 punts**
  (`temperatura-ara`), i no la pàgina: `currentFor` el fan servir els rànquings i els mapes
  dels 947 municipis, que haurien de llegir la predicció de les 43 comarques. Llegeix la
  temperatura per punt que deixa el worker de predicció (`forecast/temperatura`, la mateixa
  mitjana entre models que fa `mergeHourly`), no la predicció sencera.
  **Si falta, la fitxa torna a la lectura de l'estació**, sense error: sense model a les
  estacions, amb una estimació de més de 90 minuts, o amb un punt sense base. Per arrencar
  sense esperar el refresc A, `npm run worker:forecast -- --stations-only` (189 unitats).
  La pàgina diu d'on surt: «model meteorològic corregit amb les estacions de la XEMA del
  voltant», l'estació de referència i què marca ella, i l'enllaç a `/dades/encert`.
  Si canvia la llista de fonts de la comparativa, o el número `COMPARE_METHOD`, el registre
  es torna a començar sol: una font nova amb menys hores que les altres no es pot comparar, ni
  dies d'un mètode amb dies d'un altre.
  **El mateix dia, la muntanya.** Entre 800 i 1.500 m el mètode feia 1,23 °C i AROME sol 1,21.
  Provades tres millores contra els mateixos trenta dies: ajustar els abasts no va donar res;
  una regressió del residu contra la cota, gairebé res (0,004); i el que va funcionar van ser
  dues coses. **El model de partida**: amb `best_match` i AROME, el mètode encerta igual que
  amb tres models, i millor a totes les altituds; així que els punts de B i C de 500 m amunt
  (`AROME_FROM_M`, 1.168 punts) porten AROME, pagat amb haver deixat de demanar la sensació i
  el punt de rosada —es calculen a `mergeHourly`—. I **la deriva horària del residu**
  (`temperatura-deriva`): per a cada estació i hora del dia, quant sol canviar l'error del
  model d'una hora a la següent, que se suma al residu d'una lectura que té una hora. Amb
  totes dues: **0,94 °C** (abans 0,99) i 0,88 al nivell A; i AROME guanyat a totes les franges
  —800–1.500 m, 1,22 contra 1,26—. 134 de 184 estacions encerten més que el millor model.
  On encara es perd és en estacions amb un microclima que les veïnes no tenen —el Raval amb
  l'illa de calor, un vessant càlid, un cim— i gairebé totes per sota de 500 m, on el punt
  només té `best_match`; AROME, que ho veu, als 1.672 punts de plana que en falten no cap a la
  quota gratuïta.

- **Els avisos al mòbil: les regles abans que el codi, i un magatzem que no és el de les
  dades.** (4 de novembre de 2026.) Només avisos oficials **taronja i vermell**; de 23 a 7 h
  només el vermell (el taronja de nit surt a les set si encara val); **un missatge per
  episodi** —la clau és la de `groupWarnings()`, sense data, i es recorda fins dotze hores
  després que s'acabi—; i un sol missatge per aparell encara que hi hagi tres avisos. Tot a
  `src/lib/push-alerts.ts`, que és pur, i `npm run test:push` prova sobretot el que **no**
  s'ha d'enviar: un error aquí no dona cap error, dona un telèfon que vibra.
  **Les subscripcions van a un cubell d'R2 a part, privat** (`PUSH_R2_*`): el de les dades és
  públic i qualsevol objecte que s'hi deixés es podria baixar. Les escriu `/api/alertes`
  (Vercel) i les llegeix `worker:push` (Actions, pas a part d'`avisos.yml` amb
  `if: always()`). El registre d'episodis es desa **després** d'enviar, i si no surt cap
  missatge el worker llança abans de desar-lo: millor un avís repetit que un de perdut.
  **Sense `VAPID_PUBLIC_KEY` i el magatzem, la funció no existeix**: ni l'enllaç de la fitxa
  ni el de `/avisos`, i la pàgina diu que no està disponible. A mitges, igual: un botó que
  funciona amb una subscripció que no es desa és pitjor que no tenir botó.
  **`/privacitat` ho diu**, camp per camp. Si `PushSubscriptionRecord` guanya un camp, la
  secció «Els avisos al mòbil» l'ha de dir el mateix dia.
  Al panell del navegador d'aquest entorn les notificacions estan **bloquejades**: la pàgina
  hi surt amb el missatge de «bloquejades», i no s'hi pot provar una subscripció de debò.

- **El web en castellà és `es.tempscat.cat`, amb les mateixes rutes.** (5 de novembre de 2026.)
  Les pàgines viuen a `src/app/[lang]/…` i `next.config.ts` hi posa l'idioma segons el domini.
  Les regles —`tr(lang, ca, es)`, el català no canvia ni un byte, `lang` com a últim paràmetre,
  mai `.map(deName)`— i el glossari són a `docs/14-castella.md`. Dues coses que passen sense cap
  error: **una ruta de dades amb un segment dinàmic s'ha d'afegir a `NOT_PAGES`**, o es reescriu
  a `/ca/…` i dona 404 (va passar amb els sitemaps), i **`ES_PUBLIC` a `site.ts` mana sobre tres
  coses alhora**: la meta robots del castellà, l'`hreflang` i el seu sitemap. Una pàgina nova
  va amb `generateMetadata`, `alternatesFor(path)` i `breadcrumbLd(trail, lang)`.

- **L'AEMET deixa fer unes catorze peticions per minut per clau, i la del contingut també
  compta.** (5 de novembre de 2026.) Set municipis per minut. Anant més de pressa, cada 429 és un
  minut sencer d'espera i, com que la clau és la dels avisos, el worker d'avisos es troba el
  minut gastat. `forecast-verify.ts` va a una petició cada cinc segons, en una feina pròpia de
  `diari.yml`, i desa cada dia la predicció municipal de l'AEMET al costat de la de la fitxa per
  a 140 estacions que representen el seu poble: és la comparació amb algú que publica.

- **Contra qui es compara la fitxa: l'AEMET, yr.no i, quan hi hagi clau, el Meteocat.** (5 de
  novembre de 2026.) Cada rival es demana pel seu compte i pot fallar pel seu compte, així que
  la comparació no surt de `models.tempscat` contra `models.aemet` —serien mitjanes sobre
  pobles i dies diferents— sinó de `Scores.duels`, on cada comparació entra a les dues bandes
  alhora o a cap. yr.no demana un `User-Agent` amb contacte i és CC BY 4.0. El Meteocat es
  compara **en privat** (`worker:meteocat`, a `camp.yml`): el pla gratuït de l'API prohibeix
  difondre el que retorna, i els trossos de `worker:verify` són públics —les prediccions de 98
  estacions hi van ser des del 27 de novembre de 2026, fins que es van treure—. L'API dona
  **100 prediccions al mes** i un 429 vol dir quota esgotada: tres municipis al dia. La resta
  surt del fitxer comarcal de dades obertes, que amb una sola petició i sense clau porta la
  màxima i la mínima de demà i demà passat de totes les capitals.
  **Hora a hora, només yr.no**, que és l'únic que la dona per a un lloc en una API oberta:
  `worker:hora` (`hourly-verify.ts`, cada hora a `camp.yml`) desa el que ensenya ara la fitxa i
  el que diu yr.no del mateix instant, i `worker:verify` desa les 24 hores de demà de totes
  dues. Es puntua per dia UTC contra la XEMA, interpolant entre les dues lectures de mitja hora
  que envolten l'instant. L'ara i les hores de demà van en **trossos diferents**
  (`-ara`, `-dema`): els escriuen dos workers que podrien coincidir.

- **Passada la mitjanit, el primer dia de la sèrie diària és ahir.** (5 de novembre de 2026.)
  La sèrie comença les zero hores del dia en què es va demanar, i fins al refresc següent la
  frase d'avui llegia `daily[0]`: deia la màxima d'ahir com a d'avui, i la pluja d'avui com a de
  demà, a les 4.293 fitxes, cada nit. `forecastFor()` deixa fora els dies passats i
  `narrativeFor()` busca avui per la data. Qualsevol cosa que vulgui «avui» de la sèrie diària
  l'ha de buscar per la data, mai per la posició.

- **Qui gasta Vercel és un robot, no la gent.** (6 de novembre de 2026.) Arribat l'avís del
  75 % del pla Pro, de les 45.600 peticions que en dotze hores van haver de generar una pàgina,
  **40.010 eren d'OAI-SearchBot** (el cercador de ChatGPT) i unes 5.000 de persones. I 14.624
  d'aquelles eren a `tempscat.vercel.app`, una segona còpia del web: la canònica no l'atura.
  Ara redirigeix a `tempscat.cat` des de `next.config.ts`. El robot, a més, torna a demanar
  `/radar`, `/mapa` o `/mar` cada vint segons i **no li serveix la memòria cau de cinc minuts**
  (tot `MISS` a `iad1`, mentre que des d'aquí la segona petició ja és `HIT`). No el bloqueja
  `robots.txt` perquè és el que fa sortir el web a les respostes de ChatGPT; si torna a
  disparar el consum, la palanca és una regla de límit de peticions al Firewall de Vercel per
  a aquest `User-Agent`, no tocar el codi de les pàgines. Per mirar-ho: Observability,
  `vercel.request.count` per `bot_name` i `cache_result`.

- **La 404 de les rutes dinàmiques arriba amb el cos buit, i és de Next.** (4 de novembre de
  2026.) `notFound()` dins d'una pàgina dinàmica fa que Next 16 enviï la closca d'error
  (`<html id="__next_error__">`): estat 404 i `<head>` bons, cos buit, i la pàgina la pinta
  el navegador. `dynamicParams = false` no ho canvia amb `force-dynamic` (provat). L'únic
  arreglament és un `proxy.ts` que contesti abans de renderitzar, i no compensa: correria a
  cada petició de pàgina per 903 404 de 381.000 peticions en una setmana, la majoria robots.
  El perquè sencer és a `src/app/not-found.tsx`.

- **El widget per a altres webs: per peces, sense espai reservat i amb l'enllaç fora.** (13 de
  novembre de 2026.) `/widget/<comarca>/<municipi>?format=mini|targeta|apaisat&mostra=…&dies=0|3|5|7&tema=clar&icones=0`
  és una route handler (`src/app/widget/[...lloc]/route.ts`) que torna HTML escrit a mà
  (`src/lib/widget.ts`): cinc minuts al CDN i `noindex`. El configurador és `/widget`
  (`WidgetBuilder.tsx`). Coses que no són evidents:
  **Els avisos i les banderes no ocupen lloc quan no n'hi ha** —ho va demanar l'usuari—, així
  que l'alçada no és fixa: el widget l'anuncia amb `postMessage` i el codi que es copia porta
  les línies que l'escolten.
  **`prova=1` hi posa avisos, banderes i neu inventats** perquè el configurador ensenyi com queda
  el dia que n'hi ha. Porta el rètol «Exemple» al peu, el codi copiat no el porta mai, i
  l'alçada del codi es mesura amb un segon iframe **sense** `prova`.
  **Les icones van incrustades a l'HTML**, en base64 (`iconUri()`): cada `<img>` seria una
  petició al CDN per visita de cada web que el porti, i una visita en feia vint-i-quatre. Ara
  és **una**. `outputFileTracingIncludes` porta `public/icons/w` a la funció, i la CSP només
  deixa `img-src data:`.
  **L'enllaç que compta per als cercadors és el `<a>` de fora de l'iframe**, cap a la fitxa del
  poble, en HTML pla —ni dins de l'iframe ni escrit per l'script—, amb el nom del poble com a
  text i sense `nofollow`.
  Els paràmetres que no són a la llista donen 404, perquè cada consulta diferent és una
  entrada nova de la memòria cau. El widget **no porta línia de fonts** (també demanat): la
  dada no és la de la font tal com ve, i la fitxa, on porta l'enllaç, ho explica. La marca és
  **TempsCat**, només lletres i sense icona; el domini segueix sent `tempscat.cat`.
  `npm run check:widget` obre Chrome sense finestra (CDP, sense dependències) i mira 240 vistes
  —quatre llocs, els tres formats, totes les amplades, amb icones i sense— buscant text tallat,
  res que surti per la dreta i qualsevol petició que no sigui l'HTML. Contra el servidor en
  marxa, com `check:castella`, que ara també passa pel widget.

- **El pla Pro porta un milió de peticions al CDN al mes per a tot el compte, i un
  programa que recarregava la portada se n'havia menjat el 80 %.** (13 de novembre de 2026.)
  Vercel va avisar que el compte passaria al tram «Flat Rate CDN 10M» (20 $ al mes més) el
  20 de novembre. Del cicle, 3,06 M de peticions: 2,57 M de tempscat, i d'aquestes, **1,5 M
  en una setmana a `/`**, totes en memòria cau (99 %), en ràfegues de fins a 230.000 en una
  hora. Les feien sis IPs —connexions domèstiques de Telefónica i Digi i la xarxa de la
  CCMA— amb navegadors normals de Windows, dues o tres per segon cadascuna, i **només a `/`**.
  **No era cap programa: era el nostre web.** Agrupant a Observability per tipus de contingut,
  per `Referrer URL` i per `Prefetch Request`, les 518.000 peticions d'un dia a `/` eren
  **totes precàrregues** (`text/x-component`) fetes des de pestanyes obertes en una altra
  pàgina —`/baix-camp/cambrils`, `/val-d-aran`, `/dades`—, cadascuna a uns 16 per segon durant
  hores: el router de Next tornava a precarregar l'enllaç del logo en bucle. Només passava amb
  `/` (la ruta següent en feia 3.300) i en local, amb `next start`, **no es reprodueix**: és
  com Vercel resol la precàrrega de `/`, que es reescriu a `/ca` amb una regla pròpia. Per
  això **cap enllaç a `/` fa precàrrega** (`prefetch={false}` al logo, al peu, a la molla
  «Catalunya» de `PageHero` i `LocationHero` i a les pàgines d'error). Un enllaç nou a la
  portada, igual. Per comprovar-ho: Observability, `requestPath = /` agrupat per `Referrer URL`.
  Tres coses que no són evidents. **Una petició servida des de la memòria cau compta igual**:
  el `HIT` estalvia la funció, no la petició. **El que el Firewall denega, desafia o limita no
  compta com a petició al CDN** (documentació de preus del WAF), així que la palanca és el
  Firewall i no el codi. I **el límit de peticions es paga a part**: 0,50 $ per milió de
  peticions que la regla avalua; per això la regla només mira `/` i no tot el web. La regla és
  «Portada: 60 peticions per minut i IP», amb 429 i l'IP bloquejada **una hora** després
  d'excedir-lo. El bloqueig és **de tot el web**, no només de `/`: a 20 per minut va
  bloquejar el mateix autor mentre navegava, per la precàrrega en bucle.
  **El compte sencer no ha de passar d'1 M de peticions al mes** —és el que inclou el Pro, i
  és de l'equip, no del projecte—, així que des del 13 de novembre de 2026 el Flat Rate està
  **desactivat** (es paga per ús, a 2 $ el milió) i als tres projectes grans (tempscat, opos i
  alinea) hi ha dues regles més: **SE Ranking denegat** (un rastrejador d'enllaços per a SEO
  que no aporta res) i **«Robots grossos: 2 peticions per minut»** per JA4 (eren 5 fins al 17
  de novembre), per a `OAI-SearchBot|Amzn-SearchBot|ExaBot|GoogleOther|ClaudeBot|PerplexityBot`.
  OAI-SearchBot en feia 128.000 per setmana, més que tota la gent. Limitar no és bloquejar: a 2
  per minut són 2.880 pàgines al dia **per empremta**, i el web en té 4.300, així que segueix
  sortint a ChatGPT. Al pla Pro el límit només es pot comptar per IP o per JA4 —per
  User-Agent, que posaria un sostre a tot el robot, no s'hi pot—, i un robot gran arriba amb
  diverses empremtes: el sostre real és aquest per el nombre d'empremtes. Si un robot nou es posa al
  capdamunt de **Observability → CDN Requests → Bot Name**, va a la mateixa regla.
  Per mirar-ho: **Firewall → Traffic** dona les IPs, els agents i els camins de les últimes
  24 h, que és el que va trobar això; Observability → CDN Requests, per camí i per robot; i
  **Usage → CDN Requests per projecte**, que és el número que mana. El tram el canvia
  **Billing → Flat Rate CDN → Configure**.

- **Una visita a una fitxa eren 43 peticions al CDN, i ara n'és una.** (17 de novembre de
  2026.) Mesurat a producció a `/baix-camp/cambrils`: l'HTML, **12 precàrregues** —cada
  enllaç visible, dues o tres vegades: `/radar` i `/avisos/alertes` en feien tres—, **17
  icones** i dues textures del cel, i la resta de `/_next/static`. Les icones i les textures
  sortien amb `max-age=0, must-revalidate`, o sigui que cada visita les tornava a preguntar, i
  un 304 compta com una petició. Dues coses, i cap no la veu el lector:
  **Cap `<Link>` precarrega.** Tots els enllaços passen per `@/components/Link`, que porta
  `prefetch={false}` per defecte, i el lint prohibeix importar `next/link` enlloc més. La
  pàgina es demana en clicar, com sense JavaScript.
  **`/icons/*` i `/cel/*` es guarden una setmana al navegador** (`headers()` de
  `next.config.ts`). Els noms no porten versió: **si es canvia una icona o una textura, es
  canvia el nom del fitxer.**
  Mesurat amb `next start`: la primera visita, 31 peticions i cap precàrrega; la segona fitxa,
  **2** (l'HTML i una icona que la primera no tenia).

- **El NO₂ de les fitxes ja no és la cel·la de CAMS: és CAMS corregit amb les estacions.** (18
  de novembre de 2026.) Vallvidrera sortia amb pitjor aire que el centre de Barcelona: CAMS
  treballa a cel·les d'11 km, la de Vallvidrera és la de la Ronda de Dalt i l'Hospitalet, i la
  del centre té mig mar. I el que mesuren les estacions és al revés: l'Observatori Fabra, a 415
  m a Collserola, **7 µg/m³** de mitjana amb CAMS posant-n'hi 30; Palau Reial, Sants i
  Ciutadella, 15–20 amb CAMS a 33. CAMS posa massa NO₂ a tota l'àrea de Barcelona.
  Ara cada estació de fons i industrial de la XVPCA diu quant s'equivoca CAMS al seu punt
  —`ln((mesurat+1)/(CAMS+1))`, mitjana de 30 dies, amb CAMS demanat **a la coordenada de
  l'estació**— i cada fitxa rep la mitjana pesada de les de menys de 15 km
  (`src/lib/air-correction.ts`). Es corregeixen la concentració, el subíndex i l'índex de
  tota la sèrie abans de llegir-ne res, a `airQualityFor`, així que la fitxa, el widget, el
  feed i l'API diuen el mateix. Deixant cada estació fora, l'error horari passa de 14,8 a
  10,7 µg/m³ (92 dies, agost–novembre). Quatre coses que no són evidents:
  **Només el NO₂.** Amb el PM2,5, el PM10 i l'ozó la meitat de les estacions empitjoraven.
  **En raó, no sumant**: sumant µg l'error baixava la meitat. **El trànsit d'OpenStreetMap no
  hi és**: provat com a covariable i no hi afegia res, amb una descàrrega de 114 MB i ODbL.
  I **les estacions de trànsit no són donants**: mesuren el carrer.
  El worker de l'aire ho torna a comprovar a cada volta (`no2.check` a `air-quality.json`) i,
  si un dia la correcció no millora CAMS en la finestra, publica CAMS sol. Si la XVPCA no
  respon, igual: les cel·les surten sense correcció, que és el que hi havia. Cost: unes 170
  unitats de la quota d'aire per volta. Les estacions donants van dins de cada tros de cel·la
  —només les que poden tocar-ne algun punt—, no en un fitxer a part: la fitxa no baixa res
  més. `npm run test:air`.
- **El cel d'ara el contrasta el radar.** (18 de novembre de 2026.) A les 21 h la fitxa de
  Barcelona deia «Pluja feble» amb el radar net damunt de la ciutat: la icona i el nom del
  cel de l'hora en curs eren els del model, i el model hi posava 0,3 mm. Ara el worker del
  radar desa, per a cada un dels 3.190 punts de predicció, el dBZ màxim a menys de 4 km en
  els dos últims marcs i a menys d'1,5 km a l'últim (`radar-ara`, només els punts amb
  pluja), i `forecastFor()` corregeix **només l'hora en curs**: si el model diu pluja i el
  radar no en veu, cel dels núvols del model i 0 mm; si diu sec i el radar hi veu 20 dBZ o
  més, pluja. El titular ho diu en una línia. Les hores següents són predicció i no es toquen.
  **La frontera de la pluja és l'opacitat del píxel**: l'esquema Universal Blue pinta per
  sota de 15 dBZ (uns 0,3 mm/h) un vel beix translúcid, que és el que el radar veu a l'aire
  i sovint no arriba a terra —aquell vespre, a Barcelona, 0 dBZ—, i a partir de 15, colors
  opacs. Comptant qualsevol píxel amb tinta, Barcelona hauria seguit plovent. Amb el radar
  de més de 30 minuts no es corregeix res. `npm run test:radar`.

- **La màxima i la mínima previstes, corregides amb les estacions.** (25 de novembre de
  2026.) Comparada poble a poble, la fitxa perdia amb l'AEMET per 0,2 graus a la màxima i a
  la mínima, i amb yr.no empatava o perdia: els models **aplanen el dia** —a la XEMA, la
  màxima sortia 1,1 °C baixa i la mínima 1,3 alta, a tots els models i horitzons— i la
  fitxa ho heretava. Ara `worker:verify` publica cada dia `verify/biaix`: per a cada
  estació, l'error mitjà de `best_match` a la seva màxima i mínima dels últims 30 dies, amb
  la predicció d'un dia abans (la desada a `verify/pendent/`) contra la sèrie diària de la
  XEMA. Es recalcula sencer cada vegada, sense cap estat que es quedi a mitges.
  `forecastFor()` en fa la mitjana pesada a menys de 40 km (escales de 25 km i 300 m,
  ε 0,1) i la resta a la màxima i la mínima de **tots** els dies; les hores es mouen entre
  la correcció de la mínima i la de la màxima segons on cauen dins del dia, perquè la
  taula horària no contradigui la llista. Deixant cada estació fora: màxima de demà
  1,40 → **0,93** °C (AEMET 1,14, yr.no 1,39), mínima 1,71 → **1,33** (AEMET 1,50), i guanya
  també a tres dies. Tres coses que no són evidents:
  **L'error és el de `best_match` a l'estació, no el de la fitxa**: aquell es desa des del
  setembre a 166 estacions, i té el mateix biaix. **La fitxa que es puntua contra els rivals
  porta la correcció sense la seva pròpia estació**, o es mesuraria amb trampa. I **un
  error de més de nou dies no es fa servir**: si el worker s'atura, la predicció torna a ser
  la del model. De passada, la captura dels models descarta els dies amb menys de 20 hores:
  AROME arriba a unes 42, i la «màxima» del segon dia, feta amb la matinada, sortia 6 °C
  baixa. `npm run test:bias`.
  **La mínima a dos i tres dies** (18 de desembre de 2026): fins i tot corregida, surt uns
  0,3–0,7 °C alta, perquè l'error del model és molt més gran les nits serenes i encalmades que les
  tapades, i la correcció és una mitjana de trenta dies. Afinar-ne els paràmetres no ho arregla
  —provat sense l'estació pròpia, del 25 de novembre al 16 de desembre: `BIAS_EPS` de 0 a 0,1,
  25 o 40 km, 300 o 500 m, tot a menys de 0,015 °C—. Per això la captura desa ara, a cada model,
  la nuvolositat i el vent de la nit (`night`, de les 21 a les 8 h): amb unes tres setmanes
  es pot provar una correcció que en depengui.

- **Les route handlers amb dades d'ara tampoc no poden ser ISR.** (13 de novembre de 2026.)
  `/api/ranquings` va tornar, a la primera petició, els extrems del **6 de novembre** el dia
  13: tenia `revalidate = 600` i `stale-while-revalidate=3600`, i ISR serveix primer la còpia
  vella encara que tingui dies. És el mateix que ja s'havia arreglat a les pàgines
  (`LIVE_PAGES`), però les route handlers no passen per aquella llista. `/api/lloc`,
  `/api/ranquings` i `/avisos/feed` porten ara `dynamic = 'force-dynamic'` i
  `Vercel-CDN-Cache-Control: max-age=300`. Una route handler nova amb dades d'ara, igual.
  Al mateix temps, a petició d'un consumidor de l'API: `units` a la resposta —el vent va en
  **m/s**, i qui ho llegeix com a km/h no veu cap error—; `municipality_code` (sis xifres,
  IDESCAT) i `ine_code` (cinc, INE i AEMET) a `location` —`id` és el `codi_13` del
  Nomenclàtor—; `data_times`, que diu també quan es van mirar els avisos; `hours` validat
  (un enter d'1 a 168, i si no 400) amb `forecast.hourly_count`, perquè la sèrie en porta
  119 i abans `?hours=999` tornava 48 en silenci; i `/api/llocs` i `/api/punt`. Els enllaços
  d'exemple de `/dades` porten `prefetch={false}`: `/api/llocs` fa 1 MB i el `<Link>`
  l'hauria baixat a cada visita.

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

- **Google es compara en privat, i el que diu s'esborra.** (26 de novembre de 2026.) Les
  condicions de la Weather API només deixen desar **trenta dies** la predicció del dia en curs
  i prohibeixen refer cap producte seu. `worker:google` (`google-verify.ts`, una feina de
  `camp.yml`) la demana a les 07:50 de Madrid —el dia de Google va de 07 a 07 i a aquella hora
  ja ha començat—, la desa al **cubell privat** amb la fitxa, yr.no i OpenWeather de la mateixa
  hora, i l'endemà a partir de les 10 la puntua contra la XEMA i l'esborra. La mínima de Google
  és la de la nit **següent** (de 07 a 07), així que es compara `tMinNit` contra la XEMA en
  aquella finestra, i no la mínima natural. **Cap xifra de Google al registre d'Actions**, que en
  un repositori públic és públic: els resultats es miren amb `npm run google:encert`. I les URL
  dels errors d'HTTP passen per `safeUrl()` (`scripts/lib/http.ts`), perquè Google i OpenWeather
  volen la clau a l'adreça. **Apple (WeatherKit) i Tomorrow.io no hi són**: les seves condicions
  prohibeixen desar-ne les dades o fer-ne comparatives, també en privat.

- **La previsió del radar: es mou el radar, no es pinta el model.** (29 de novembre de 2026.)
  L'intent de setembre, retirat, pintava el model hora a hora i no s'assemblava al radar. Ara
  `worker:nowcast` agafa la composició europea d'OPERA —1 km, cada 5 minuts, CC BY 4.0, sense
  clau, uns 5 minuts de retard, amb els radars espanyols i francesos—, mesura cap on es mou la
  pluja (`src/lib/nowcast.ts`) i avança l'última imatge dues hores. Coses que no són evidents:
  **el magatzem principal d'OPERA no té les composicions**; són al que anomenen «de reserva».
  **Al navegador hi viatja la dada i no un dibuix**: un atles amb les 49 imatges en gris i els
  moviments; el color, la mostra bicúbica i el moviment entre imatges els fa el shader
  (`rain-layer.ts`). Una petició en comptes de quaranta-nou, i el pas del passat al futur no es
  nota. **El detall del moviment caduca** (`RELAX`): mantenint-lo, a dues hores les taques
  s'estiren en fils. **Hi ha parcs eòlics** que surten com un nucli de 60 dBZ clavat a lloc, i
  els treu `src/lib/clutter.ts`, que només mira taques petites i soles: la primera versió no
  mirava el voltant i es menjava la vora de la pluja feble.
  Mesurat a 20 zones plujoses d'Europa, els dies 27 i 28: índex d'encert (CSI, 15 dBZ, 5 km de
  tolerància) **0,94 a 30 minuts, 0,85 a una hora, 0,71 a dues**, contra 0,86, 0,75 i 0,60 de
  no moure res. A Catalunya no s'ha pogut mesurar perquè no hi plovia: el worker **es puntua
  sol** a cada volta amb pluja —refà la previsió de fa dues hores i la compara amb el que ha
  vingut— i ho acumula a `opera/encert.json`. **És pública des del 17 de desembre de 2026**
  (`NOWCAST_PUBLIC`), després de 19 dies amb pluja a Catalunya: CSI 0,87, 0,75 i 0,55 a 30, 60
  i 120 minuts, contra 0,82, 0,66 i 0,48 de no moure res. Perd els dies que la pluja gairebé
  no es mou (10 i 11 de desembre). Amb OPERA de més de 30 minuts el mapa torna sol al radar
  de RainViewer, sense previsió.
  El cel d'ara (`radar-now.ts`) segueix sortint de RainViewer: OPERA dona el màxim de la
  columna, i els llindars no són els mateixos.

- **Plou d'aquí a uns minuts: el radar a la fitxa.** (29 de novembre de 2026.) Quan hi ha pluja a
  menys de 30 km o la predicció en posa en les tres hores següents, la fitxa porta una targeta
  (`RainNearby.tsx`): la frase, un mapa de 130 km centrat al poble i l'enllaç a `/radar?lloc=`,
  que hi obre ampliat. La resta de dies no hi és, i si la pluja només la diu la predicció no hi
  ha mapa, que sortiria buit. Mapa, frase i distància surten **del mateix radar**: el públic és
  RainViewer (`around` de `radar-ara`); amb `NOWCAST_PUBLIC` (a `radar-grid.ts`) o `?futur=1`, el
  d'OPERA (`opera/punts`), que hi afegeix «hi plourà d'aquí a uns 20 minuts».
  Les frases (`src/lib/rain-soon.ts`) miren la part d'un cercle que creix amb l'antelació.
  Calibrat amb 20 episodis d'Europa: «plourà», fins a 30 minuts, 94 % (81 % amb l'hora a ±15
  min); de 30 a 60, 81 % i 51 %; «és possible», 75, 63 i 51 % a 30, 60 i 120 minuts. Per això
  l'hora només es diu fins a trenta minuts. El worker les puntua punt per punt a
  `opera/encert.json` (`phrases`, `caught`), i amb la pluja de Catalunya (29 de novembre – 17
  de desembre) «plourà» de 30 a 60 minuts va encertar només el **68 %** i «és possible»
  d'una a dues hores, el **45 %**. Des que és pública, «plourà» arriba fins a 30 minuts i «és
  possible», fins a una hora (`SURE_MAX`, `MAYBE_MAX`). I només anuncia una mica menys de la
  meitat de la pluja que arriba: la que neix al lloc no la veu. Per això cap frase diu «no
  plourà». El titular i la targeta surten del mateix radar (`operaVerdict` a `radar-now.ts`).
  El contorn s'arrodoneix a una graella i es clava a la vora de la finestra: sense això, la
  targeta pesava 34 kB en gzip; ara, uns 10.

- **Les rutes hora a hora: el temps de cada punt, a l'hora de passar-hi.** (29 de novembre de
  2026.) La fitxa d'un itinerari diu el punt més fred i el més càlid (altitud, quilòmetre i
  hora), on i quan comença la pluja, si el que cau és neu, i quin dia i a quina hora convé
  sortir. Es tria amb un **formulari, mai amb enllaços**: 683 itineraris per 5 dies per 15 hores
  serien 50.000 adreces per als robots. Els de més de deu hores van per trams d'un dia, i un GR
  per etapes porta el temps de cada etapa a la pàgina de l'eix. El càlcul és a
  `src/lib/route-walk.ts` (`npm run test:route`) i les dades les porta `route-weather.ts`.
  **La temperatura d'un cim no es treu amb 6,5 °C per quilòmetre** (`src/lib/lift-temp.ts`):
  mesurat amb 17 estacions de més de 1.400 m, 28 dies de novembre, juliol i febrer (30.000
  hores), s'equivocava d'1,99 °C, i de nit, dos graus cap al fred. Barrejant-hi la isozero,
  1,35. Els pesos són ajustats amb aquestes mateixes dades. La correcció de les estacions de la
  vall es va fonent fins a 600 m de desnivell: més amunt ja no és el seu error.
  **El vent no es puja**: és el de la zona, i la pàgina ho diu. El sentit de la marxa surt de
  `from`/`to` o de l'ordre de les vies, i es pot girar. La pujada del perfil (`upM`) només
  serveix per al temps a peu quan OSM no porta el desnivell —mediana 0,98 del d'OSM en 168— i
  no es publica mai. Els 21 sense perfil no tenen res d'això.
  `data:routes` hi desa `points` i `zones` (quin lloc fa la predicció de cada tros): **si es
  refà el territori, s'han de refer les rutes**, o `zones` apuntarà a llocs que ja no hi són.

- **Els itineraris locals i els cosits.** (29 de novembre de 2026.) Als GR i PR-C s'hi
  afegeixen 218 de xarxa local: els SL-C de cinc quilòmetres o més, els TC de la Cerdanya i una
  llista a mà (`LOCAL_PICKED` a `12-routes.ts`). No fan mai eix. Les grimpades no hi són a posta
  (la cresta del Besiberri): la regla de Naismith hi donaria un temps fals. Dels 21 sense
  perfil en queden 12: `sewLoose()` cus sense els accessos i saltant talls de fins a 300 m, i
  Carros de Foc passa de 59,7 a 54,2 km perquè ja no compta les pujades als refugis.
  **Després de tocar la llista, `npm run data:base`**, o els mapes nous surten amb forats; i
  `data:cims`. **Un lot de geometria desat pot ser d'una llista anterior** i li falta algú:
  treure un nom de la llista en feia desaparèixer un altre sense cap error; ara es demana a part.
- **Els cims.** (29 de novembre de 2026.) 135, a `/cims/<slug>`: de Wikidata (**CC0**), amb set
  Viquipèdies o més o triats a mà, dins de Catalunya o a la ratlla, a 450 m o més i amb
  l'altitud comprovada contra el model d'elevació. No creen cap punt de predicció. El bloc
  del temps és `AltitudeWeather.tsx`, el mateix dels itineraris. L'article surt de
  `withArticle()` —«al Puigmal»— i en castellà va en minúscula («en el Puigmal»). La llista no
  ensenya temperatures: serien les 43 comarques de predicció en una pàgina.
  El dibuix (29 de novembre de 2026): `18-cims.ts` treu la **silueta real** de cada cim del model
  d'elevació —des de la direcció on més destaca— a `cims-siluetes.json`; `CimPanorama` hi posa
  la temperatura a cada alçada, la isozero i la cota de neu, amb el mateix càlcul que la targeta
  d'ara; `CimMap` és el topogràfic, amb la finestra de `cimBox()` de `mercator.ts`, que també fa
  servir `data:base`. El mapa de `/cims` són enllaços d'HTML damunt de l'SVG, sense script.
- **Els itineraris, dibuixats i per zones.** (29 de novembre de 2026.) `/senderisme/rutes` té el
  mapa amb tots els camins i vuit zones; cada zona, `/senderisme/rutes/zona/<slug>`, el seu mapa
  clicable i una targeta per itinerari amb el perfil. El dibuix surt de `routes-mini.json`
  (`data:routes-mini`, que `data:routes` ja crida): **si es toca la geometria, s'ha de refer**.
  Els colors són els de les marques: vermell GR, groc PR-C, verd local. El filtre és un formulari.
  El perfil de la targeta té un eix de 300 m com a mínim perquè un passeig pla es vegi pla.
- **Els pantans i els extrems, dibuixats.** (29 de novembre de 2026.) A `/aigua`, cada pantà és
  una secció (`ReservoirTank.tsx`) on la part blava és el percentatge **en àrea** —és de volum, no
  d'alçada— amb la ratlla de fa trenta dies, i una fila de dipòsits tan amples com la seva
  capacitat. A `/ranquings`, `ExtremesMap.tsx` posa cada extrem al seu lloc.
- **Les seccions, dibuixades.** (29 de novembre de 2026.) `/neu` i `/senderisme` porten la silueta
  real de cada estació i el perfil del Pirineu (`data:muntanya`, `scripts/20-muntanya.ts`). A
  `/neu` els dies que vénen diuen quina part de les pistes seria de neu: isozero i pluja de la
  predicció del poble de l'estació, que són sis trossos de comarca com a molt. A `/mar` i
  `/nautica`, l'onada dels tres dies (`SeaSpark`) amb la **mateixa escala a tots els trams**. A
  `/aire`, cada valor contra la guia de l'OMS per a 24 hores, que és l'únic llindar comparable amb
  una mitjana diària; l'ozó no en porta. A `/avisos`, un mapa per dia.

- **Comparat amb el normal: només quan és estrany, i sempre des de quan.** (3 de desembre de
  2026.) La fitxa porta la targeta `NormalCard` quan la màxima o la mínima de l'estació cau per
  sota del 20 % o per damunt del 80 % dels mateixos dies (±7) de tots els anys de la sèrie
  (`daySpreadsOf` a `climate-math.ts`, que fa `worker:history` per als dies d'avui −2 a +4 i
  desa al tros de l'estació, **no** al monòlit). D'avui només es diu el que ja no pot canviar
  —una màxima alta, una mínima baixa—; d'ahir, tot. Es compara la lectura **de l'estació**
  (`stationExtremes`), no la corregida a la cota del poble, i la setmana d'aquest any queda fora
  dels talls. No toca la predicció. `npm run test:climate`.
  Els embassaments, contra el mateix dia de cada any des del 2000 (`gn9e-3qhr`, la sèrie diària
  de l'ACA), a `/aigua` i a la fitxa. **El nom de Sant Ponç no és el mateix a les dues sèries**
  —a la del dia a dia porta davant «Central - CHS2289»—, i sense treure-ho el total no trobava
  cap any complet i no sortia, sense cap error. El total només compta un any si hi són tots.

- **Els plans de Protecció Civil: tots a `/avisos`, i a la fitxa només els del temps.** (3 de
  desembre de 2026.) `worker:plans` (`civil-plans.ts`, un pas d'`avisos.yml`) llegeix
  `wj9c-j6vf`, que té la llicència oberta de la Generalitat, com la XEMA. **Una llista buida
  és el cas normal** i es publica igual: és la que fa que l'alerta d'ahir deixi de sortir. La
  font **no diu on**, així que a la fitxa (`CivilPlans variant="fitxa"`) només hi van
  l'INUNCAT, el VENTCAT, el NEUCAT i l'ALLAUCAT —i el PROCICAT si el text parla del temps—,
  en alerta o emergència; un INFOCAT és un incendi concret i a l'altra punta del país
  semblaria a tocar. El dia que es va fer no hi havia cap pla activat: la forma de les files
  surt de còpies d'Internet Archive (l'INUNCAT del 2 d'octubre de 2026), i està escrita a
  `src/lib/civil-plans.ts`. `npm run test:warnings`.

- **L'API de dades té límit: 5 peticions cada 10 minuts per IP.** (3 de desembre de 2026.)
  Regla del Firewall de Vercel sobre `^/api/(lloc|llocs|punt|ranquings)(/|$)`, amb 429. Un sol
  client d'Oracle Cloud en feia 3.900 al dia. **`/api/cerca` i `/api/aprop` en queden fora**:
  les fa servir el web mateix, i el cercador en fa una per tecla. Si una ruta nova de l'API
  l'ha de fer servir el web, no pot casar amb aquella expressió. Vercel no deixa finestres de
  més de 600 segons. Al mateix temps, `/cameres/i/` denega `OreaStudio|WordPress`, que
  enllaçaven les imatges des dels seus webs (unes 1.600 peticions al dia).

- **Una revisió feta des de fora, sense context, va trobar el que les proves no miren.** (11 de
  desembre de 2026.) Coses que cal recordar: **la màxima i la mínima d'avui surten del que
  l'estació ja ha mesurat més les hores que queden**, no del dia sencer del model
  (`withObservedToday`, amb `hourly`): a les vuit del vespre, Malgrat deia «Mín. 5°» per una
  hora del matí que ja havia passat amb 6,2. **L'etiqueta curta i la llarga d'un codi de temps
  diuen el mateix** (`weather-codes.ts`). **El final d'un avís és el de l'últim fitxer de
  l'AEMET**, que n'emet un per dia (`endLabel`). Davant d'un número, `deNumber()`: «d'1,2 m».
  I `/sitemap.xml` no pot ser una ruta: xoca amb `sitemap.ts` i el web sencer dona 500; l'índex
  viu a `/sitemap-index.xml` i s'hi arriba amb una reescriptura.

- **Les hores que vénen parteixen de la temperatura d'ara.** (11 de desembre de 2026.) «Ara» va
  corregida amb les lectures d'ara i les hores següents, només amb l'error mitjà de trenta dies:
  Esterri deia 8,4° i, al cap de mitja hora, 5. `fadeNow()` (`now-temperature.ts`) hi suma la
  diferència i l'esvaeix en vuit hores, o en cinc si se surt entre les 8 i les 14 h, perquè la
  inversió del matí es trenca: amb vuit a tot arreu, la màxima d'avui empitjorava. Mesurat amb
  185 estacions, deixant cada una fora, tardor i estiu: l'error a una hora, 1,31 → 1,14 i 1,30 →
  1,19 °C; a partir de sis, igual. La màxima i la mínima dels dies es mouen amb les seves hores.
  Sense cap estació a prop no es toca res. `npm run test:bias`.

- **Les hores amb minuts van amb dos punts als dos idiomes**, i en una frase surten de
  `hourSpoken()`: «les 17:54 h». (12 de desembre de 2026.) Amb el punt, la mateixa fitxa deia
  «17.54 h» i «17:54». I **no hi ha `og:url` a posta**: qui comparteix llegeix la canònica, que
  hi és a totes les pàgines, i posar un `openGraph` a una pàgina substitueix el del layout
  sencer, amb el risc de deixar-la sense la imatge que hereta.

- **L'encert de la previsió és públic, i la finestra no es tria.** (11 de desembre de 2026.)
  `/dades/encert` ensenya l'error de la màxima i la mínima de la fitxa, l'AEMET i yr.no a un, dos
  i tres dies: els **últims trenta dies** i només els casos on hi ha totes les fonts
  (`rivalsWindow()` a `verify.ts`). Ho fa `worker:verify` amb els mateixos fitxers que llegeix
  per al biaix, i ho desa a `verify/rivals`. `Scores.duels` no servia: acumula des del 5 de
  novembre i barreja els mètodes que la fitxa ha tingut. OpenWeather hi entra sola quan té el 80 %
  dels dies, i una antelació, quan en té catorze. Google i el Meteocat, mai: són privats. Les
  barres van per ordre d'error, també quan guanya un altre. Sense el fitxer, la secció no hi és.

- **El widget del radar viu al magatzem, no a Vercel.** (17 de desembre de 2026.)
  `https://dades.tempscat.cat/widget/radar.html` és un HTML fix (`src/lib/radar-widget.ts`)
  que pregunta ell mateix per `opera/index.json` i ensenya `opera/i/<instant>.png`, i torna a
  preguntar cada cinc minuts. Així una web amb molt de trànsit que el porti no gasta **cap**
  petició de Vercel, i R2 no cobra la sortida. Les opcions van després de `#` —el punt
  marcat, tema i idioma—, que no arriba al servidor. **De zoom només n'hi ha un, i petit**
  (`RADAR_WIDGET_ZONE_ZOOM`): ho va demanar l'usuari, perquè un radar serveix per veure si la
  pluja s'acosta, i de massa a prop no es veu d'on ve. **Fa córrer l'última hora** amb l'hora de
  cada imatge: llegeix l'atles de `/radar` (`opera/a/<instant>.webp`, uns 200 kB amb tot) i el pinta
  ell mateix amb la paleta que li passa el worker; no baixa dotze PNG. Amb «reduir el moviment»,
  només l'última. El panell d'aquest entorn té el moviment reduït: per veure'l córrer, una còpia
  amb `still=false`. `worker:nowcast` el torna a pujar només si
  el publicat és diferent (comparant amb el que serveix `dades.tempscat.cat`, no amb el disc).
  El configurador és a `/widget#radar`, sense JavaScript: cada tria és un enllaç. **No porta
  el crèdit d'OPERA a posta**, ho va decidir l'usuari: el crèdit és a `/radar`, on porta. El
  fons de fora de Catalunya és gris i no blau, per no pintar de mar l'Aragó i França.
  El panell del navegador d'aquest entorn no pinta iframes d'un altre origen: el widget es
  prova servint-lo des del mateix origen.
