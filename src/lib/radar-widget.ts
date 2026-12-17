/**
 * El widget del radar: l'última imatge del radar europeu damunt de les
 * comarques, per posar a qualsevol web. Prémer-lo obre `/radar`.
 *
 * ## Per què és un fitxer fix al magatzem, i no una route handler
 *
 * Cada vegada que algú obre una web que el porta, el navegador el demana. Servit
 * per Vercel, cada una seria una petició al CDN, que és el que paga el compte
 * (`AGENTS.md`, «El pla Pro porta un milió de peticions»). Servit des de
 * `dades.tempscat.cat`, que és R2, **no costa res**: R2 no factura la sortida.
 *
 * Per això el fitxer **no canvia** a cada imatge. És sempre el mateix HTML, i és
 * ell qui pregunta per `opera/index.json` —del mateix origen, sense CORS— quina
 * és l'última imatge, i torna a preguntar cada cinc minuts. El worker del radar
 * només el torna a pujar quan el seu contingut canvia (`radar-nowcast.ts`).
 *
 * ## L'hora que es mou
 *
 * Fa córrer l'última hora de radar, amb l'hora de cada imatge. No baixa dotze
 * PNG: llegeix l'atles que ja fa servir `/radar` (`opera/a/<instant>.webp`, uns
 * 200 kB amb les quaranta-nou imatges), en treu les tretze últimes observades i
 * les pinta ell mateix amb la paleta del radar. Mentre no ho ha fet, i si
 * alguna cosa falla, ensenya la imatge fixa (`opera/i/<instant>.png`). Amb
 * «reduir el moviment» al sistema, només l'última. Amb la pestanya amagada,
 * s'atura.
 *
 * ## Les opcions van després de `#`
 *
 * `#l=/garrigues/l-albages&c=0.73,41.43&z=1&n=l'Albagés&tema=clar&lang=es`: `c` marca
 * el punt, i `z=1` s'apropa a la seva zona.
 * Un fitxer fix no llegeix cap consulta, i el fragment, a més, no arriba mai al
 * servidor: totes les webs comparteixen la mateixa entrada de la memòria cau.
 * El que hi ve s'escriu amb `textContent` i `setAttribute`, mai com a HTML, i
 * el camí de l'enllaç es valida: el pot escriure qualsevol.
 *
 * ## El que queda fora de Catalunya no és mar
 *
 * El fons és gris i no blau: no sabem on hi ha mar fora del contorn, i pintar-hi
 * blau pintaria l'Aragó i França de mar (`AGENTS.md`, `CoastMap`).
 *
 * ## Per què no diu d'on és el radar
 *
 * Ho va decidir l'usuari: el crèdit és a `/radar`, on porta el widget.
 *
 * ## Restricció
 *
 * No importa res: el fa servir el worker, que el puja, i `/widget`, que en
 * construeix el codi.
 */

/** On viu, dins del magatzem. */
export const RADAR_WIDGET_KEY = 'widget/radar.html';
/** L'adreça pública, que és la que va al codi que es copia. */
export const RADAR_WIDGET_URL = `https://dades.tempscat.cat/${RADAR_WIDGET_KEY}`;
/**
 * Quant s'apropa «la zona»: prou per veure el poble, i prou ample per veure
 * d'on ve la pluja, que és el que es mira en un radar. Més a prop no se
 * n'ofereix: es veuria si plou, però no si s'hi acosta.
 */
export const RADAR_WIDGET_ZONE_ZOOM = 1.6;

export interface RadarWidgetOptions {
  /** El camí de la fitxa, per obrir `/radar` centrat allà. */
  path?: string;
  /** El punt que es marca, en graus. */
  lon?: number;
  lat?: number;
  /** Si s'apropa a la zona del punt; si no, Catalunya sencera amb el punt marcat. */
  zone?: boolean;
  /** El nom que es marca al mapa. */
  name?: string;
  theme?: 'fosc' | 'clar';
  lang?: 'ca' | 'es';
}

/** El fragment de l'adreça a partir de les opcions. Sense res, Catalunya en fosc i en català. */
export function radarWidgetHash(o: RadarWidgetOptions): string {
  const p: string[] = [];
  if (o.path) p.push(`l=${encodeURIComponent(o.path)}`);
  if (o.lon != null && o.lat != null) {
    p.push(`c=${o.lon.toFixed(3)},${o.lat.toFixed(3)}`);
    if (o.zone) p.push('z=1');
    if (o.name) p.push(`n=${encodeURIComponent(o.name)}`);
  }
  if (o.theme === 'clar') p.push('tema=clar');
  if (o.lang === 'es') p.push('lang=es');
  return p.length ? `#${p.join('&')}` : '';
}

interface MapData {
  width: number;
  height: number;
  projection: { minX: number; minY: number; scale: number };
  features: Array<{ d: string }>;
}

/** El que el worker sap de la imatge: la finestra del radar en píxels de `WORLD_PX`. */
interface View { x0: number; y0: number; w: number; h: number }

/**
 * L'atles del radar (`opera/a/<instant>.webp`): les imatges en files de `cols`,
 * cada una de la mida de `View`, en gris (dBZ × `DBZ_SCALE`), i la de `now` és
 * l'última observada. `lut` és el color de cada byte, quatre bytes per valor:
 * el mateix `rainColor()` del radar, calculat pel worker.
 */
interface Atlas { cols: number; now: number; step: number; lut: Uint8Array }

/** Imatges de passat que es fan córrer: una hora, de cinc en cinc minuts. */
const LOOP = 12;

/** Les quatre capitals, per orientar-se. */
const CITIES: Array<[string, number, number]> = [
  ['Barcelona', 2.17, 41.39], ['Girona', 2.82, 41.98], ['Lleida', 0.62, 41.62], ['Tarragona', 1.25, 41.12],
];

const r = (v: number) => Math.round(v * 10) / 10;

/**
 * Marge al voltant de Catalunya, en unitats del mapa (uns 30 km). La pluja sol
 * arribar de l'Aragó o del mar, i és el que es vol veure venir: tallant a la
 * ratlla, no se'n veuria res fins que ja fos a dins.
 */
const MARGIN = 110;

/**
 * L'HTML sencer. És determinista: amb el mateix mapa i la mateixa finestra surt
 * byte a byte igual, i és el que permet no tornar-lo a pujar.
 */
export function radarWidgetHtml(map: MapData, view: View, worldPx: number, atlas: Atlas): string {
  const p = map.projection;
  const toMap = (mx: number, my: number): [number, number] => [(mx - p.minX) * p.scale, (my - p.minY) * p.scale];
  // Píxel del radar → radiants de Mercator (la mateixa regla que `tileToMap`).
  const [ix, iy] = toMap((view.x0 / worldPx * 2 - 1) * Math.PI, (view.y0 / worldPx * 2 - 1) * Math.PI);
  const iw = (view.w / worldPx) * 2 * Math.PI * p.scale;
  const ih = (view.h / worldPx) * 2 * Math.PI * p.scale;
  const merc = (lon: number, lat: number) => toMap((lon * Math.PI) / 180, -Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)));
  const land = map.features.map((f) => f.d).join('');
  const cities = CITIES.map(([n, lon, lat]) => {
    const [x, y] = merc(lon, lat);
    return `<g class="city" data-x="${r(x)}" data-y="${r(y)}"><circle cx="${r(x)}" cy="${r(y)}" r="5"/><text x="${r(x + 11)}" y="${r(y + 10)}">${n}</text></g>`;
  }).join('');

  const script = `(function(){
var P=${JSON.stringify({ minX: p.minX, minY: p.minY, scale: p.scale, w: map.width, h: map.height })};
var q={};location.hash.slice(1).split('&').forEach(function(kv){var i=kv.indexOf('=');if(i>0){try{q[kv.slice(0,i)]=decodeURIComponent(kv.slice(i+1))}catch(e){}}});
var es=q.lang==='es';
if(q.tema==='clar')document.documentElement.className='clar';
document.documentElement.lang=es?'es':'ca';
var site=es?'https://es.tempscat.cat':'https://tempscat.cat';
var href=site+'/radar';
if(/^(\\/[a-z0-9-]+){2,3}$/.test(q.l||''))href+='?lloc='+q.l;
var a=document.getElementById('a');a.setAttribute('href',href);
a.setAttribute('title',es?'Abrir el radar en TempsCat':'Obre el radar a TempsCat');
var svg=document.getElementById('m');
var c=(q.c||'').split(',').map(Number);
function merc(lon,lat){return[(lon*Math.PI/180-P.minX)*P.scale,(-Math.log(Math.tan(Math.PI/4+lat*Math.PI/360))-P.minY)*P.scale]}
var k=1;
if(c.length===2&&c[0]>-1&&c[0]<4.5&&c[1]>39.8&&c[1]<43.6){
var pt=merc(c[0],c[1]);
if(q.z==='1'){var s=P.w/${RADAR_WIDGET_ZONE_ZOOM};k=1/${RADAR_WIDGET_ZONE_ZOOM};svg.setAttribute('viewBox',(pt[0]-s/2)+' '+(pt[1]-s/2)+' '+s+' '+s)}
var g=document.getElementById('here');g.style.display='';
g.querySelector('circle').setAttribute('cx',pt[0]);g.querySelector('circle').setAttribute('cy',pt[1]);
var t=g.querySelector('text');t.setAttribute('x',pt[0]+12*k);t.setAttribute('y',pt[1]-12*k);t.textContent=(q.n||'').slice(0,60);
Array.prototype.forEach.call(svg.querySelectorAll('.city'),function(e){if(Math.hypot(e.getAttribute('data-x')-pt[0],e.getAttribute('data-y')-pt[1])<40)e.style.display='none'});
}
svg.style.setProperty('--k',k);
Array.prototype.forEach.call(svg.querySelectorAll('.city circle'),function(e){e.setAttribute('r',6*k)});
document.querySelector('#here circle').setAttribute('r',9*k);
document.getElementById('h').textContent=es?'Radar de lluvia':'Radar de pluja';
var img=document.getElementById('r'),tm=document.getElementById('t'),bar=document.getElementById('bar'),last=0,age=0;
var fmt=new Intl.DateTimeFormat(es?'es-ES':'ca-ES',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit'});
var A=${JSON.stringify({ cols: atlas.cols, w: view.w, h: view.h, now: atlas.now, step: atlas.step, n: LOOP })};
var L=atob('${btoa(String.fromCharCode(...atlas.lut))}'),LUT=new Uint8Array(1024);for(var i=0;i<1024;i++)LUT[i]=L.charCodeAt(i);
var still=matchMedia('(prefers-reduced-motion: reduce)').matches;
if(still)bar.parentNode.style.display='none';
var frames=[],j=0,timer=0;
function label(t,end){tm.textContent=fmt.format(new Date(t*1000))+' h'+(end&&age>=30?(es?' · hace '+age+' min':' · fa '+age+' min'):'')}
function show(n){var f=frames[n];img.setAttribute('href',f[0]);label(f[1],n===frames.length-1);bar.style.width=(frames.length>1?100*n/(frames.length-1):100)+'%'}
function tick(){clearTimeout(timer);if(!frames.length||document.hidden)return;show(j);if(frames.length<2)return;var end=j===frames.length-1;j=end?0:j+1;timer=setTimeout(tick,end?2000:450)}
/* Una imatge de l'atles, ampliada al doble sobre els dBZ —no sobre el color— i pintada. */
function paint(src,k){var w=A.w,h=A.h,ox=(k%A.cols)*w,oy=Math.floor(k/A.cols)*h,d=src.getImageData(ox,oy,w,h).data;
var W=w*2,H=h*2,c=document.createElement('canvas');c.width=W;c.height=H;var g=c.getContext('2d'),o=g.createImageData(W,H),p=o.data;
for(var y=0;y<H;y++){var sy=Math.max(0,(y+.5)/2-.5),y0=Math.min(h-1,Math.floor(sy)),y1=Math.min(h-1,y0+1),fy=sy-y0;
for(var x=0;x<W;x++){var sx=Math.max(0,(x+.5)/2-.5),x0=Math.min(w-1,Math.floor(sx)),x1=Math.min(w-1,x0+1),fx=sx-x0;
var v=(d[(y0*w+x0)*4]*(1-fx)+d[(y0*w+x1)*4]*fx)*(1-fy)+(d[(y1*w+x0)*4]*(1-fx)+d[(y1*w+x1)*4]*fx)*fy,b=Math.round(v)*4,q=(y*W+x)*4;
p[q]=LUT[b];p[q+1]=LUT[b+1];p[q+2]=LUT[b+2];p[q+3]=LUT[b+3]}}
g.putImageData(o,0,0);return c.toDataURL()}
function animate(time){var a=new Image();a.onload=function(){try{
var c=document.createElement('canvas');c.width=a.width;c.height=a.height;var g=c.getContext('2d',{willReadFrequently:true});g.drawImage(a,0,0);
var out=[];for(var n=still?A.n:0;n<=A.n;n++){var k=A.now-A.n+n;out.push([paint(g,k),time-(A.n-n)*A.step])}
if(time!==last)return;frames=out;j=0;tick();
}catch(e){}};a.src='/opera/a/'+time+'.webp'}
function load(){fetch('/opera/index.json',{cache:'no-cache'}).then(function(r){return r.json()}).then(function(x){
var time=x&&x.data&&x.data.time;if(!time)return;
age=Math.round((Date.now()/1000-time)/60);
if(time!==last){last=time;if(!frames.length){img.setAttribute('href','/opera/i/'+time+'.png');label(time,true)}animate(time)}
}).catch(function(){})}
load();setInterval(load,300000);
document.addEventListener('visibilitychange',function(){if(!document.hidden){load();tick()}});
})();`;

  return `<!doctype html>
<html lang="ca"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Radar · TempsCat</title>
<style>
:root{--bg:#15181d;--land:#1c2a3f;--line:#40567a;--ink:#e8eef6;--muted:#a9b8cc;--dot:#e8eef6}
.clar{--bg:#dddcd6;--land:#fbfbf8;--line:#9aa8b6;--ink:#17222e;--muted:#4d5b6a;--dot:#17222e}
html,body{margin:0;height:100%;background:var(--bg);font:14px/1.2 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:var(--ink)}
a{position:relative;display:block;height:100%;color:inherit;text-decoration:none;overflow:hidden}
svg{display:block;width:100%;height:100%}
.land{fill:var(--land)}
.edge{fill:none;stroke:var(--line);stroke-width:1px;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.city circle,#here circle{fill:var(--dot)}
.city text,#here text{fill:var(--ink);font-size:calc(36px * var(--k,1));font-weight:600;paint-order:stroke;stroke:var(--bg);stroke-width:calc(7px * var(--k,1));stroke-linejoin:round}
#here circle{stroke:var(--bg);stroke-width:calc(3px * var(--k,1))}
#here text{font-size:calc(40px * var(--k,1))}
.top{position:absolute;left:10px;top:8px;right:10px;display:flex;gap:8px;align-items:baseline;text-shadow:0 0 4px var(--bg),0 0 8px var(--bg)}
.top b{font-weight:700}
#t{color:var(--muted);font-variant-numeric:tabular-nums}
.brand{position:absolute;right:10px;bottom:8px;font-weight:600;text-shadow:0 0 4px var(--bg),0 0 8px var(--bg)}
.brand b{color:#5fb3ff}.clar .brand b{color:#1f6fc4}
.track{position:absolute;left:10px;bottom:12px;width:64px;height:3px;border-radius:2px;background:color-mix(in srgb,var(--muted) 35%,transparent)}
#bar{height:100%;width:100%;border-radius:2px;background:var(--ink)}
</style></head>
<body><a id="a" href="https://tempscat.cat/radar" target="_blank" rel="noopener">
<svg id="m" viewBox="${-MARGIN} ${-MARGIN} ${map.width + 2 * MARGIN} ${map.height + 2 * MARGIN}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Radar">
<path id="land" class="land" d="${land}"/>
<image id="r" x="${r(ix)}" y="${r(iy)}" width="${r(iw)}" height="${r(ih)}" preserveAspectRatio="none"/>
<use href="#land" class="edge"/>
${cities}
<g id="here" style="display:none"><circle cx="0" cy="0"/><text></text></g>
</svg>
<div class="top"><b id="h">Radar de pluja</b><span id="t"></span></div>
<span class="track" aria-hidden="true"><span id="bar" style="display:block"></span></span>
<span class="brand">Temps<b>Cat</b></span>
</a>
<script>${script}</script>
</body></html>
`;
}
