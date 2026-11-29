import {
  ATLAS_COLS, ATLAS_FRAMES, ATLAS_ROWS, DBZ_SCALE, MOTIONS, MOTION_EVERY, MOTION_PX, MOTION_SCALE, PAST_STEPS, VIEW,
  WORLD_PX,
} from '@/lib/radar-grid';
import { rainColor } from '@/lib/radar-now';

/**
 * La pluja del radar, passada i prevista, com una capa pròpia de MapLibre.
 *
 * ## Per què no són imatges
 *
 * Perquè una imatge cada cinc minuts va a salts, i el salt entre el radar i la
 * previsió és el que feia que l'intent de setembre de 2026 es veiés malament.
 * Aquí la targeta té totes les intensitats i el moviment, i en pot dibuixar
 * **qualsevol instant**: entre dues imatges, fa avançar la d'abans i retrocedir
 * la de després seguint el moviment, i les barreja. El passat i el futur són
 * el mateix dibuix.
 *
 * ## El color va després
 *
 * S'interpola la intensitat i al final es pinta, amb els mateixos colors de
 * sempre (`rainColor`). I la mostra és bicúbica: un píxel del radar és un
 * quilòmetre, i ampliat amb la interpolació normal surten rombes.
 *
 * Les trampes de les capes pròpies —la matriu bona, el VAO propi, que ningú
 * repinta si no es demana— són a `AGENTS.md`; `wind-layer.ts` ja les va pagar.
 */

const VERT = `#version 300 es
in vec2 a_pos;
uniform mat4 u_matrix;
uniform vec4 u_box;
out vec2 v_uv;
void main() {
  v_uv = a_pos;
  gl_Position = u_matrix * vec4(mix(u_box.xy, u_box.zw, a_pos), 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 v_uv;
out vec4 color;
uniform sampler2DArray u_rain;
uniform sampler2DArray u_flow;
uniform sampler2D u_lut;
uniform vec2 u_size;
uniform float u_t;
uniform float u_alpha;

// Quatre lectures bilineals fan una B-spline cúbica.
float cubic(vec2 p, float layer) {
  vec2 c = p - 0.5;
  vec2 f = fract(c);
  c -= f;
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 a = w0 + w1;
  vec2 b = w2 + w3;
  vec2 pa = (c - 0.5 + w1 / a) / u_size;
  vec2 pb = (c + 1.5 + w3 / b) / u_size;
  return (texture(u_rain, vec3(pa.x, pa.y, layer)).r * a.x * a.y
        + texture(u_rain, vec3(pb.x, pa.y, layer)).r * b.x * a.y
        + texture(u_rain, vec3(pa.x, pb.y, layer)).r * a.x * b.y
        + texture(u_rain, vec3(pb.x, pb.y, layer)).r * b.x * b.y);
}

vec2 flowAt(vec2 uv, float epoch) {
  float e = clamp(epoch, 0.0, ${(MOTIONS - 1).toFixed(1)});
  vec2 a = texture(u_flow, vec3(uv, floor(e))).rg;
  vec2 b = texture(u_flow, vec3(uv, ceil(e))).rg;
  return (mix(a, b, fract(e)) * 255.0 - 128.0) / ${MOTION_SCALE.toFixed(1)};
}

void main() {
  float k = floor(u_t);
  float f = u_t - k;
  vec2 p = v_uv * u_size;
  float dbz = 0.0;
  if (f < 0.01) {
    dbz = cubic(p, k);
  } else {
    vec2 m = flowAt(v_uv, u_t / ${MOTION_EVERY.toFixed(1)});
    dbz = mix(cubic(p - m * f, k), cubic(p + m * (1.0 - f), k + 1.0), f);
  }
  vec4 c = texture(u_lut, vec2((dbz * 255.0 + 0.5) / 256.0, 0.5));
  color = vec4(c.rgb, 1.0) * c.a * u_alpha;
}`;

/** L'opacitat de la pluja: prou per llegir el mapa de sota. */
const OPACITY = 0.82;
/** I la de la previsió a dues hores vista: com més lluny, menys se'n sap. */
const OPACITY_FAR = 0.5;

/** Els bytes d'una imatge, tal com són: sense gestió de color ni alfa premultiplicat. */
async function pixels(url: string, w: number, h: number): Promise<Uint8ClampedArray> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`el radar no ha arribat (${res.status})`);
  const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  if (bmp.width !== w || bmp.height !== h) throw new Error('el radar ha arribat amb una altra mida');
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('el navegador no deixa llegir el radar');
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, w, h).data;
}

export interface RainData { rain: Uint8Array; flow: Uint8Array }

const FW = VIEW.w / MOTION_PX;
const FH = VIEW.h / MOTION_PX;

/** Baixa una volta del radar i la deixa com la vol la targeta: una capa per imatge. */
export async function loadRain(atlasUrl: string, motionUrl: string): Promise<RainData> {
  const aw = ATLAS_COLS * VIEW.w;
  const [a, m] = await Promise.all([
    pixels(atlasUrl, aw, ATLAS_ROWS * VIEW.h),
    pixels(motionUrl, FW, FH * MOTIONS),
  ]);
  const rain = new Uint8Array(VIEW.w * VIEW.h * ATLAS_FRAMES);
  for (let k = 0; k < ATLAS_FRAMES; k++) {
    const ox = (k % ATLAS_COLS) * VIEW.w;
    const oy = Math.floor(k / ATLAS_COLS) * VIEW.h;
    for (let y = 0; y < VIEW.h; y++) {
      let from = ((oy + y) * aw + ox) * 4;
      let to = (k * VIEW.h + y) * VIEW.w;
      for (let x = 0; x < VIEW.w; x++, from += 4, to++) rain[to] = a[from];
    }
  }
  const flow = new Uint8Array(FW * FH * MOTIONS * 2);
  for (let i = 0; i < FW * FH * MOTIONS; i++) {
    flow[i * 2] = m[i * 4];
    flow[i * 2 + 1] = m[i * 4 + 1];
  }
  return { rain, flow };
}

/** La intensitat a un píxel de la finestra visible, en dBZ. Per dir què hi ha en un lloc. */
export function dbzAt(data: RainData, frame: number, x: number, y: number): number {
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (px < 0 || py < 0 || px >= VIEW.w || py >= VIEW.h) return 0;
  return data.rain[(frame * VIEW.h + py) * VIEW.w + px] / DBZ_SCALE;
}

export class RainLayer {
  readonly id = 'pluja';
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;

  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buffer: WebGLBuffer | null = null;
  private rainTex: WebGLTexture | null = null;
  private flowTex: WebGLTexture | null = null;
  private lutTex: WebGLTexture | null = null;
  private loc = new Map<string, WebGLUniformLocation | null>();
  private pendingData: RainData | null = null;
  private loaded = false;
  /** L'instant que es dibuixa, en passos des de la primera imatge. */
  private t = PAST_STEPS;
  private shown = true;
  private repaint: () => void;

  constructor(repaint: () => void) {
    this.repaint = repaint;
  }

  setData(data: RainData) {
    this.pendingData = data;
    this.repaint();
  }

  setTime(t: number) {
    this.t = Math.max(0, Math.min(ATLAS_FRAMES - 1, t));
    this.repaint();
  }

  show(on: boolean) {
    this.shown = on;
    this.repaint();
  }

  onAdd(_map: unknown, gl: WebGL2RenderingContext) {
    this.gl = gl;
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(`la pluja no compila: ${gl.getShaderInfoLog(sh)}`);
      return sh;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`la pluja no s'enllaça: ${gl.getProgramInfoLog(p)}`);
    this.program = p;
    for (const n of ['u_matrix', 'u_box', 'u_rain', 'u_flow', 'u_lut', 'u_size', 'u_t', 'u_alpha']) {
      this.loc.set(n, gl.getUniformLocation(p, n));
    }

    this.vao = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(p, 'a_pos');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const lut = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) lut.set(rainColor(i / DBZ_SCALE), i * 4);
    this.lutTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    this.unpack(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut);
    this.filter(gl, gl.TEXTURE_2D);
  }

  /** MapLibre deixa posat com vol ell que es llegeixin els bytes, i no és com els tenim. */
  private unpack(gl: WebGL2RenderingContext) {
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }

  private filter(gl: WebGL2RenderingContext, target: number) {
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private upload(gl: WebGL2RenderingContext, data: RainData) {
    this.unpack(gl);
    this.rainTex ??= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.rainTex);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.R8, VIEW.w, VIEW.h, ATLAS_FRAMES, 0, gl.RED, gl.UNSIGNED_BYTE, data.rain);
    this.filter(gl, gl.TEXTURE_2D_ARRAY);
    this.flowTex ??= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.flowTex);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RG8, FW, FH, MOTIONS, 0, gl.RG, gl.UNSIGNED_BYTE, data.flow);
    this.filter(gl, gl.TEXTURE_2D_ARRAY);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    this.loaded = true;
  }

  onRemove() {
    const gl = this.gl;
    if (!gl) return;
    if (this.program) gl.deleteProgram(this.program);
    if (this.buffer) gl.deleteBuffer(this.buffer);
    if (this.vao) gl.deleteVertexArray(this.vao);
    for (const t of [this.rainTex, this.flowTex, this.lutTex]) if (t) gl.deleteTexture(t);
    this.gl = null;
  }

  render(
    gl: WebGL2RenderingContext,
    options: { defaultProjectionData: { mainMatrix: Float32Array | number[] } },
  ) {
    if (!this.program) return;
    if (this.pendingData) {
      const data = this.pendingData;
      this.pendingData = null;
      this.upload(gl, data);
    }
    if (!this.loaded || !this.shown) return;

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.rainTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.flowTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.uniform1i(this.loc.get('u_rain')!, 0);
    gl.uniform1i(this.loc.get('u_flow')!, 1);
    gl.uniform1i(this.loc.get('u_lut')!, 2);
    gl.uniformMatrix4fv(this.loc.get('u_matrix')!, false, options.defaultProjectionData.mainMatrix as Float32Array);
    gl.uniform4f(
      this.loc.get('u_box')!,
      VIEW.x0 / WORLD_PX, VIEW.y0 / WORLD_PX, (VIEW.x0 + VIEW.w) / WORLD_PX, (VIEW.y0 + VIEW.h) / WORLD_PX,
    );
    gl.uniform2f(this.loc.get('u_size')!, VIEW.w, VIEW.h);
    gl.uniform1f(this.loc.get('u_t')!, this.t);
    const ahead = Math.max(0, (this.t - PAST_STEPS) / (ATLAS_FRAMES - 1 - PAST_STEPS));
    gl.uniform1f(this.loc.get('u_alpha')!, OPACITY + (OPACITY_FAR - OPACITY) * ahead);

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    gl.bindVertexArray(null);
    // Les unitats es deixen buides: MapLibre hi posarà les seves i no ha de trobar-hi una matriu de textures.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  }
}
