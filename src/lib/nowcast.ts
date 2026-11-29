/**
 * La previsió del radar: cap on es mou la pluja, i on serà d'aquí a una estona.
 *
 * ## Què fa
 *
 * El que fan els serveis meteorològics per a les dues hores següents: mesurar
 * el moviment dels ecos en les últimes imatges i avançar l'última seguint-lo.
 * No és cap model del temps: no fa néixer ni morir cap tempesta, i per això
 * perd encert amb cada minut. El que guanya és que **és el mateix radar**:
 * mateixa forma, mateixa resolució, i un pas del present al futur que no es
 * nota.
 *
 * ## Com es mesura el moviment
 *
 * Lucas-Kanade dens i piramidal. El moviment de cada zona es busca primer en
 * una imatge molt reduïda, on un eco ràpid només s'ha mogut un píxel, i es va
 * afinant. Els tensors **se sumen sobre unes quantes parelles d'imatges**
 * abans de resoldre: amb una sola parella, el soroll d'un eco que creix es
 * llegeix com un moviment. I on no hi ha eco, el moviment és el del voltant.
 *
 * ## Restricció
 *
 * No importa res: el carreguen el worker, la pàgina i les proves.
 */

/** Un camp en una graella de `w`×`h`, per files. */
export interface Field { w: number; h: number; d: Float32Array }

/** El moviment, en píxels per pas (d'una imatge a la següent), cap a la dreta i cap avall. */
export interface Flow { w: number; h: number; u: Float32Array; v: Float32Array }

const make = (w: number, h: number): Field => ({ w, h, d: new Float32Array(w * h) });

/** Una mitjana mòbil de radi `r`, en una direcció. Fora de la graella es repeteix la vora. */
function boxPass(src: Float32Array, dst: Float32Array, n: number, lines: number, step: number, stride: number, r: number) {
  const k = 1 / (2 * r + 1);
  for (let l = 0; l < lines; l++) {
    const o = l * stride;
    const first = src[o];
    const last = src[o + (n - 1) * step];
    let sum = first * (r + 1);
    for (let i = 0; i < r; i++) sum += i < n ? src[o + i * step] : last;
    for (let i = 0; i < n; i++) {
      sum += i + r < n ? src[o + (i + r) * step] : last;
      sum -= i - r - 1 >= 0 ? src[o + (i - r - 1) * step] : first;
      dst[o + i * step] = sum * k;
    }
  }
}

/** Un gaussià aproximat amb tres mitjanes mòbils: el mateix dibuix a cost constant. */
export function blur(f: Field, sigma: number): Field {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  let a = Float32Array.from(f.d);
  let b = new Float32Array(a.length);
  for (let i = 0; i < 3; i++) {
    boxPass(a, b, f.w, f.h, 1, f.w, r); [a, b] = [b, a];
    boxPass(a, b, f.h, f.w, f.w, 1, r); [a, b] = [b, a];
  }
  return { w: f.w, h: f.h, d: a };
}

/** El valor en un punt, interpolat. Fora de la graella, la vora. */
export function sampleAt(f: Field, x: number, y: number): number {
  const cx = x < 0 ? 0 : x > f.w - 1 ? f.w - 1 : x;
  const cy = y < 0 ? 0 : y > f.h - 1 ? f.h - 1 : y;
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = x0 + 1 < f.w ? x0 + 1 : x0;
  const y1 = y0 + 1 < f.h ? y0 + 1 : y0;
  const tx = cx - x0;
  const ty = cy - y0;
  const a = f.d[y0 * f.w + x0] * (1 - tx) + f.d[y0 * f.w + x1] * tx;
  const b = f.d[y1 * f.w + x0] * (1 - tx) + f.d[y1 * f.w + x1] * tx;
  return a * (1 - ty) + b * ty;
}

/** La meitat de gran, fent la mitjana de cada quatre píxels. */
function half(f: Field): Field {
  const o = make(f.w >> 1, f.h >> 1);
  for (let y = 0; y < o.h; y++) {
    for (let x = 0; x < o.w; x++) {
      const i = 2 * y * f.w + 2 * x;
      o.d[y * o.w + x] = (f.d[i] + f.d[i + 1] + f.d[i + f.w] + f.d[i + f.w + 1]) / 4;
    }
  }
  return o;
}

export interface FlowOptions {
  /** Nivells de la piràmide. */
  levels: number;
  /** La finestra on es busca un mateix moviment, en píxels de cada nivell. */
  window: number;
  iterations: number;
  /** Suavitzat final, en píxels del nivell fi, pesat per on hi ha senyal. */
  smooth: number;
}

/** Els valors surten de mesurar-ho: vegeu `AGENTS.md`, «La previsió del radar». */
export const FLOW_DEFAULTS: FlowOptions = { levels: 5, window: 9, iterations: 4, smooth: 6 };

/**
 * El moviment de la pluja a partir d'unes quantes imatges seguides, de la més
 * vella a la més nova. Cal que n'hi hagi almenys dues.
 *
 * El moviment surt a **la meitat de la resolució** de les imatges, però
 * expressat en píxels d'elles per pas: un moviment és una cosa llisa, i a
 * resolució sencera costaria quatre vegades més sense dir res de nou.
 */
export function motion(frames: Field[], opts: FlowOptions = FLOW_DEFAULTS): Flow {
  if (frames.length < 2) throw new Error('per mesurar un moviment calen dues imatges');
  // Es treballa amb ecos suavitzats i retallats: ni el gra ni un pic de pedra han de manar.
  const pyramids = frames.map((f) => {
    const clipped: Field = { w: f.w, h: f.h, d: f.d.map((v) => Math.min(Math.max(v, 0), 50)) };
    const levels = [blur(half(clipped), 1)];
    while (levels.length < opts.levels && Math.min(levels[levels.length - 1].w, levels[levels.length - 1].h) >= 24) {
      levels.push(half(levels[levels.length - 1]));
    }
    return levels;
  });

  let flow: Flow | null = null;
  for (let l = pyramids[0].length - 1; l >= 0; l--) {
    const { w, h } = pyramids[0][l];
    const n = w * h;
    const u = new Float32Array(n);
    const v = new Float32Array(n);
    if (flow) {
      const fu: Field = { w: flow.w, h: flow.h, d: flow.u };
      const fv: Field = { w: flow.w, h: flow.h, d: flow.v };
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          u[y * w + x] = 2 * sampleAt(fu, (x - 0.5) / 2, (y - 0.5) / 2);
          v[y * w + x] = 2 * sampleAt(fv, (x - 0.5) / 2, (y - 0.5) / 2);
        }
      }
    }

    for (let it = 0; it < opts.iterations; it++) {
      const xx = make(w, h); const yy = make(w, h); const xy = make(w, h);
      const xt = make(w, h); const yt = make(w, h);
      for (let k = 1; k < pyramids.length; k++) {
        const A = pyramids[k - 1][l];
        const B = pyramids[k][l];
        const fwd = make(w, h);
        const back = make(w, h);
        // Cada meitat del camí es desfà per una banda: així el resultat no
        // depèn de quina de les dues imatges s'agafa com a referència.
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = y * w + x;
            fwd.d[i] = sampleAt(B, x + u[i] / 2, y + v[i] / 2);
            back.d[i] = sampleAt(A, x - u[i] / 2, y - v[i] / 2);
          }
        }
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            const gx = (fwd.d[i + 1] - fwd.d[i - 1] + back.d[i + 1] - back.d[i - 1]) / 4;
            const gy = (fwd.d[i + w] - fwd.d[i - w] + back.d[i + w] - back.d[i - w]) / 4;
            const dt = fwd.d[i] - back.d[i];
            // Un canvi molt gran no és moviment: és un eco que neix o que mor.
            const c = 1 / (1 + (dt / 12) ** 2);
            xx.d[i] += c * gx * gx; yy.d[i] += c * gy * gy; xy.d[i] += c * gx * gy;
            xt.d[i] += c * gx * dt; yt.d[i] += c * gy * dt;
          }
        }
      }
      const [XX, YY, XY, XT, YT] = [xx, yy, xy, xt, yt].map((f) => blur(f, opts.window));
      const reg = 0.05;
      for (let i = 0; i < n; i++) {
        const a = XX.d[i] + reg;
        const c = YY.d[i] + reg;
        const b = XY.d[i];
        const det = a * c - b * b;
        const du = (-c * XT.d[i] + b * YT.d[i]) / det;
        const dv = (b * XT.d[i] - a * YT.d[i]) / det;
        // Un pas de més d'un píxel per iteració no és de fiar: per això hi ha piràmide.
        const len = Math.hypot(du, dv);
        const s = len > 1 ? 1 / len : 1;
        u[i] += du * s;
        v[i] += dv * s;
      }
      // El senyal, per saber on el moviment s'ha mesurat i on no: el valor propi petit.
      const weight = make(w, h);
      for (let i = 0; i < n; i++) {
        const tr = XX.d[i] + YY.d[i];
        const dif = Math.hypot(XX.d[i] - YY.d[i], 2 * XY.d[i]);
        weight.d[i] = Math.max(0, (tr - dif) / 2);
      }
      const sm = spread(u, v, weight, l === 0 ? opts.smooth : opts.window / 2);
      u.set(sm.u);
      v.set(sm.v);
    }
    flow = { w, h, u, v };
  }
  return { w: flow!.w, h: flow!.h, u: flow!.u.map((x) => x * 2), v: flow!.v.map((x) => x * 2) };
}

/** Suavitza un moviment fent pesar més les zones on s'ha pogut mesurar. */
function spread(u: Float32Array, v: Float32Array, weight: Field, sigma: number) {
  const { w, h } = weight;
  // Una saturació, perquè un sol nucli molt intens no arrossegui tot el voltant.
  const wt = weight.d.map((x) => x / (x + 1) + 1e-4);
  let sw = 0; let su = 0; let sv = 0;
  for (let i = 0; i < wt.length; i++) { sw += wt[i]; su += wt[i] * u[i]; sv += wt[i] * v[i]; }
  const mu = su / sw;
  const mv = sv / sw;
  const W = blur({ w, h, d: wt }, sigma);
  const U = blur({ w, h, d: u.map((x, i) => x * wt[i]) }, sigma);
  const V = blur({ w, h, d: v.map((x, i) => x * wt[i]) }, sigma);
  // On no hi ha senyal a prop, el moviment mitjà de tota la imatge.
  const base = 0.003;
  return {
    u: U.d.map((x, i) => (x + base * mu) / (W.d[i] + base)),
    v: V.d.map((x, i) => (x + base * mv) / (W.d[i] + base)),
  };
}

/** El radi del moviment llis, en píxels del moviment, i quants passos dura el detall. */
export const RELAX = { sigma: 12, steps: 12 };

/**
 * L'última imatge avançada `steps` passos, i tots els d'entremig.
 *
 * Cap enrere i sempre des de l'original: per a cada píxel es refà el camí fins
 * d'on ve i es llegeix allà. Llegint cada pas de l'anterior, la imatge es
 * tornaria borrosa a cada volta.
 *
 * El detall del moviment **caduca**: un remolí de vint quilòmetres és cert ara
 * i d'aquí a una hora ja no hi és. Mantenint-lo, les taques s'estiren en fils.
 * Així que comença amb el moviment mesurat i, amb els passos, passa a un de
 * molt més llis: és el que encerta més de prop i el que queda natural de lluny.
 */
export function extrapolate(
  last: Field, flow: Flow, steps: number, relax: { sigma: number; steps: number } = RELAX,
): Field[] {
  const { w, h } = last;
  const fu: Field = { w: flow.w, h: flow.h, d: flow.u };
  const fv: Field = { w: flow.w, h: flow.h, d: flow.v };
  const gu = blur(fu, relax.sigma);
  const gv = blur(fv, relax.sigma);
  const sx = flow.w / w;
  const sy = flow.h / h;
  const X = new Float32Array(w * h);
  const Y = new Float32Array(w * h);
  for (let i = 0; i < X.length; i++) { X[i] = i % w; Y[i] = Math.floor(i / w); }
  const out: Field[] = [];
  for (let s = 0; s < steps; s++) {
    const f = make(w, h);
    const mix: Field = { w: flow.w, h: flow.h, d: new Float32Array(flow.u.length) };
    const miy: Field = { w: flow.w, h: flow.h, d: new Float32Array(flow.u.length) };
    const a = Math.exp(-s / relax.steps);
    for (let i = 0; i < mix.d.length; i++) {
      mix.d[i] = a * fu.d[i] + (1 - a) * gu.d[i];
      miy.d[i] = a * fv.d[i] + (1 - a) * gv.d[i];
    }
    for (let i = 0; i < X.length; i++) {
      const gx = (X[i] + 0.5) * sx - 0.5;
      const gy = (Y[i] + 0.5) * sy - 0.5;
      const u = sampleAt(mix, gx, gy);
      const v = sampleAt(miy, gx, gy);
      X[i] -= u;
      Y[i] -= v;
      const inside = X[i] >= 0 && Y[i] >= 0 && X[i] <= w - 1 && Y[i] <= h - 1;
      f.d[i] = inside ? sampleAt(last, X[i], Y[i]) : 0;
    }
    out.push(f);
  }
  return out;
}

/** Els píxels que passen el llindar, i els que en tenen un a `tol` píxels o menys (en quadrat). */
function maskOf(f: Field, threshold: number, tol: number): { m: Uint8Array; n: Uint8Array } {
  const { w, h } = f;
  const m = Uint8Array.from(f.d, (x) => (x >= threshold ? 1 : 0));
  if (!tol) return { m, n: m };
  const pass = (src: Uint8Array, n: number, lines: number, step: number, stride: number) => {
    const dst = new Uint8Array(src.length);
    for (let l = 0; l < lines; l++) {
      const o = l * stride;
      let end = -1;
      for (let i = -tol; i < n; i++) {
        const j = i + tol;
        if (j < n && src[o + j * step]) end = j + tol;
        if (i >= 0 && i <= end) dst[o + i * step] = 1;
      }
    }
    return dst;
  };
  return { m, n: pass(pass(m, w, h, 1, w), h, w, w, 1) };
}

/** Encerts, falses alarmes i no vistos d'un llindar, amb una tolerància en píxels. */
export function contingency(pred: Field, obs: Field, threshold: number, tol: number, margin = 0): [number, number, number] {
  const P = maskOf(pred, threshold, tol);
  const O = maskOf(obs, threshold, tol);
  let hit = 0;
  let alarm = 0;
  let miss = 0;
  for (let y = margin; y < pred.h - margin; y++) {
    for (let x = margin; x < pred.w - margin; x++) {
      const i = y * pred.w + x;
      if (P.m[i]) { if (O.n[i]) hit++; else alarm++; }
      if (O.m[i] && !P.n[i]) miss++;
    }
  }
  return [hit, alarm, miss];
}
