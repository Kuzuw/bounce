/** Ekran kartında renk işleme: hazır sahneyi ya da klibi alır, istenen görünümle tek kare döndürür. */
import { tx } from '../words.js';
import { sceneSource } from './scenes.js';

/** Sıra önemli: gölgelendiricideki `look` bu sıradaki numaradır. */
export const LOOKS = [
  ['dv', tx('El kamerası'), tx('Eski dijital kamera, patlak ışık, canlı renk')],
  ['gumus', tx('Siyah beyaz'), tx('Sert kontrast, iri gren')],
  ['termal', tx('Termal'), tx('Isı kamerası renkleri')],
  ['yesil', tx('Gece görüşü'), tx('Yeşil, karlı, parlak')],
  ['soguk', tx('Soğuk'), tx('Mavi gölgeler, solgun ten')],
  ['kan', tx('Kırmızı'), tx('Siyah ve kırmızı')],
  ['film', tx('Sıcak film'), tx('Işık taşması, gren, sıcak ton')],
  ['negatif', tx('Negatif'), tx('Ters çevrilmiş, soğuk')],
  ['sade', tx('Sade'), tx('Görüntünün kendi rengi')],
  ['canli', tx('Canlı'), tx('Renkler biraz daha dolu')],
  ['vurucu', tx('Vurucu'), tx('Sert kontrast, dolu gölgeler')],
  ['sicak', tx('Sıcak'), tx('Güneş tonu, temiz görüntü')],
];
/** Renk ve efekt ayarları, hepsi -100..100 ya da 0..100; 0 hiçbir şey yapmaz. */
export const TUNE = { exposure: 0, contrast: 0, saturation: 0, hue: 0, warmth: 0, grain: 0, glow: 0, vignette: 0, lines: 0, soften: 0 };

const VERTEX = `#version 300 es
void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; gl_Position = vec4(p, 0, 1); }`;

const GRADE = `#version 300 es
precision highp float;
uniform sampler2D image; uniform vec2 size, source, move; uniform vec4 place; // place: yakınlık, eğim, ayna, renk kayması
// tone: pozlama, kontrast, doygunluk, ton; dust: gren, parlama, kenar, çizgi; mood: sıcaklık, yumuşatma
uniform vec4 tone, dust; uniform vec2 mood;
uniform float frame, slide, flash, unit;  uniform int look; uniform bool upright;
out vec4 color;
float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
vec3 at(vec2 u, float lod) {
  u = 1. - abs(1. - abs(u)); // Kenardan taşarsa ayna gibi devam eder, boşluk görünmez.
  return textureLod(image, u, lod).rgb;
}
vec3 glow(vec2 u, float lod) { vec3 c = vec3(0); vec2 r = exp2(lod) / source; for (int i = 0; i < 8; i++) { float a = float(i) * .785; c += at(u + vec2(cos(a), sin(a)) * r * .9, lod); } return c / 8.; }
float luma(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
/** Karanlık çekimi kendiliğinden açar: karenin ortalama ışığına bakar. */
float lift() { float m = 0.; for (int i = 0; i < 9; i++) m += luma(textureLod(image, vec2(i % 3, i / 3) * .3 + .2, 6.).rgb); return clamp(.33 / (m / 9. + .02), .8, 3.4); }
vec3 ramp(float v) {
  vec3 c = mix(vec3(.015, .0, .06), vec3(.2, .02, .52), smoothstep(.0, .24, v)); c = mix(c, vec3(.72, .06, .55), smoothstep(.2, .46, v)); c = mix(c, vec3(1., .33, .12), smoothstep(.42, .66, v));
  c = mix(c, vec3(1., .82, .2), smoothstep(.63, .84, v)); return mix(c, vec3(1., 1., .9), smoothstep(.84, 1., v));
}
float curve(float v, float k) { v = clamp(v, 0., 1.); return mix(v, v * v * (3. - 2. * v), k); }
void main() {
  vec2 p = gl_FragCoord.xy / size, q = p - .5; vec2 fit = size.x / size.y > source.x / source.y ? vec2(1., (size.y / size.x) * (source.x / source.y)) : vec2((size.x / size.y) * (source.y / source.x), 1.);
  float wide = size.x / size.y; q.x *= wide; q = mat2(cos(place.y), -sin(place.y), sin(place.y), cos(place.y)) * q; q.x /= wide;
  vec2 u = .5 + q * fit / place.x + move; if (place.z > .5) u.x = 1. - u.x; if (!upright) u.y = 1. - u.y;
  float base = max(0., log2(source.x * fit.x / size.x)); // Küçültürken pırıltı olmasın.
  float sharp = (look == 0 ? base + .35 : base) + mood.y * 3.2;
  vec3 c;
  if (slide > .002) { c = vec3(0); for (int i = 0; i < 9; i++) c += at(u + vec2(slide * (float(i) - 4.) / 8., 0), sharp); c /= 9.; }
  else c = at(u, sharp);
  if (place.w > .0005) c = vec3(at(u + vec2(place.w, 0), sharp).r, c.g, at(u - vec2(place.w, 0), sharp).b);
  float open = pow(lift(), look == 0 || look == 6 ? .4 : look == 8 ? 0. : look == 4 ? .75 : .95); c *= open;
  vec3 bloom = open * glow(u, base + 3.2), wash = open * glow(u, base + 5.); float v = luma(c), edge = v - luma(bloom);
  vec2 dot2 = floor(gl_FragCoord.xy / unit); float fine = min(1., size.x / 640.), g1 = fine * (h(dot2 + mod(frame, 97.) * 13.7) - .5), g2 = fine * (soft(gl_FragCoord.xy / (unit * 2.6) + frame * 7.1) - .5); float dark = 1. - smoothstep(.0, .9, v);
  float corner = dot(p - .5, p - .5);

  if (look == 0) { // El kamerası: renk bilgisi ışıktan daha bulanık, kenarlar yapay keskin, parlaklar yanık.
    vec3 chroma = open * at(u + vec2(3. / source.x, 0), base + 2.2); float y = v + edge * .55; c = y + (chroma - luma(chroma)) * 1.65; c = c * 1.16 - .035; c += max(bloom - .55, 0.) * .9; c = vec3(curve(c.r, .45), curve(c.g, .45), curve(c.b, .45)); c *= vec3(1.0, 1.02, .97);
    c *= 1. - .05 * mod(floor(gl_FragCoord.y / unit), 2.); c += g2 * .07 + g1 * .035;
  } else if (look == 1) { float y = curve(curve((v + edge * .6 - .44) * 1.28 + .5, 1.), .6) + max(luma(wash) - .5, 0.) * .35; c = vec3(y + g1 * .2 * (.45 + dark) + g2 * .13); c *= 1. - corner * .7;
  } else if (look == 2) { float y = clamp(pow(mix(v, luma(bloom), .35), .8) * 1.12 + max(luma(wash) - .25, 0.) * .3, 0., 1.); y = floor(y * 40. + g1 * .8) / 40.; c = ramp(y + g2 * .035);
  } else if (look == 3) { float y = pow(mix(v, luma(bloom), .3), .72) * 1.1 + luma(wash) * .25; y = curve(y, .6) + g1 * .15 * (.4 + dark) + g2 * .08; c = vec3(.1, 1., .28) * y * .82 + vec3(.55, .9, .6) * pow(max(y, 0.), 5.) * .5; c *= .9 + .1 * sin(gl_FragCoord.y * 1.6 / unit); c *= 1. - corner * 1.25;
  } else if (look == 4) { float y = curve(v * 1.05, .6); c = mix(vec3(y), c, .28); c = mix(vec3(.015, .055, .085), vec3(.78, .95, 1.), curve(luma(c), .3)) * (.45 + .6 * c / max(luma(c), .05)) ; c += max(wash - .4, 0.) * vec3(.1, .35, .45); c += g1 * .07 + g2 * .04; c *= 1. - corner * .75;
  } else if (look == 5) { float y = curve(curve((v + edge * .4 - .46) * 1.25 + .5, 1.), .4); c = mix(vec3(.02, .0, .004), vec3(.86, .035, .03), smoothstep(.04, .72, y)); c = mix(c, vec3(1., .86, .74), smoothstep(.78, 1.05, y)); c += (g1 * .14 + g2 * .08) * vec3(1., .3, .3);
  } else if (look == 6) { vec3 halo = max(bloom - .42, 0.) * vec3(1.15, .34, .12) + max(wash - .45, 0.) * vec3(.6, .22, .1); c = c * vec3(1.06, .97, .8) + halo; c = mix(vec3(luma(c)), c, .84); c = vec3(curve(c.r, .55), curve(c.g, .5), curve(c.b, .35)); c = c * .92 + vec3(.045, .03, .035); c += g1 * .1 * (.4 + dark) + g2 * .06; c *= 1. - corner * .7;
    float dust = step(.99965, h(floor(gl_FragCoord.xy / (unit * 3.)) + floor(frame / 2.) * 1.7)); c += dust * .5;
  } else if (look == 7) { float y = 1. - curve(v, .4); c = mix(vec3(.02, .03, .07), vec3(.82, .93, 1.), pow(y, 1.5)); c = mix(c, 1. - open * at(u, sharp), .22); c += g1 * .09; c *= 1. - corner * .8;
  } else if (look == 9) { c = mix(vec3(v), c, 1.32); c = vec3(curve(c.r, .25), curve(c.g, .25), curve(c.b, .25)) + g1 * .02;
  } else if (look == 10) { c = mix(vec3(v), c, 1.22); c = (c - .47) * 1.3 + .47; c = vec3(curve(c.r, .5), curve(c.g, .5), curve(c.b, .5)); c += (1. - smoothstep(0., .45, v)) * vec3(-.02, .008, .03) + g1 * .03;
  } else if (look == 11) { c *= vec3(1.12, 1.01, .84); c = vec3(curve(c.r, .2), curve(c.g, .2), curve(c.b, .2)) + max(bloom - .6, 0.) * vec3(.3, .16, .05) + g1 * .02;
  } else { c += max(bloom - .7, 0.) * .25 + g1 * .03; }
  c *= exp2(tone.x * 1.6); c = (c - .5) * (tone.y < 0. ? 1. + tone.y * .7 : 1. + tone.y * 1.2) + .5; c += vec3(.11, .02, -.12) * mood.x;
  if (abs(tone.w) > .001) { float a = tone.w * 3.1416, s = sin(a), k = cos(a); c = mat3(.299 + .701 * k + .168 * s, .299 - .299 * k - .328 * s, .299 - .3 * k + 1.25 * s, .587 - .587 * k + .33 * s, .587 + .413 * k + .035 * s, .587 - .588 * k - 1.05 * s, .114 - .114 * k - .497 * s, .114 - .114 * k + .292 * s, .114 + .886 * k - .203 * s) * c; }
  c = mix(vec3(luma(c)), c, 1. + tone.z * (tone.z < 0. ? 1. : 1.4));
  c += max(mix(bloom, wash, .5) - .35, 0.) * dust.y * 1.6; c += (g1 * .3 + g2 * .18) * dust.x; c *= 1. - corner * dust.z * 2.2; c *= 1. - dust.w * .45 * mod(floor(gl_FragCoord.y / unit), 2.);
  color = vec4(mix(clamp(c, 0., 1.), vec3(1), flash), 1);
}`;

/** Ekran kartı yoksa ya da kapalıysa yaklaşık karşılıklar; uygulama yine çalışır. */
const PLAIN = {
  dv: 'saturate(1.5) contrast(1.15)', gumus: 'grayscale(1) contrast(1.6)', termal: 'grayscale(1) contrast(1.4) sepia(1) hue-rotate(250deg) saturate(6)', yesil: 'grayscale(1) sepia(1) hue-rotate(65deg) saturate(4)',
  soguk: 'saturate(0.5) contrast(1.15) hue-rotate(10deg)', kan: 'grayscale(1) contrast(1.5) sepia(1) hue-rotate(-50deg) saturate(7)', film: 'sepia(0.35) contrast(1.08)', negatif: 'invert(1) saturate(0.4)', sade: 'none', canli: 'saturate(1.3)', vurucu: 'contrast(1.3) saturate(1.2)', sicak: 'sepia(0.2) saturate(1.2)',
};

const sizeOf = (image) => [image.displayWidth || image.videoWidth || image.width, image.displayHeight || image.videoHeight || image.height];

function compile(gl, fragment) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  const at = {};
  return { program, at: (name) => (at[name] ??= gl.getUniformLocation(program, name)) };
}

/** `detail`: hazır sahnelerin çizildiği yükseklik. */
export function makeStage(detail) {
  const canvas = new OffscreenCanvas(16, 16);
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: false });
  if (!gl) return plainStage();
  const scenes = new Map();
  const [wide, tall] = [Math.round((detail * 16) / 9), detail];
  let grade = compile(gl, GRADE), lost = false;
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); lost = true; });
  const texture = () => {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return made;
  };
  const photo = texture(), drawn = texture();
  gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(wide)) + 1, gl.RGBA8, wide, tall);
  const into = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, into);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, drawn, 0);
  gl.bindVertexArray(gl.createVertexArray());

  function paintScene({ scene, seed, time }) {
    if (!scenes.has(scene)) scenes.set(scene, compile(gl, sceneSource(scene)));
    const { program, at } = scenes.get(scene);
    gl.bindFramebuffer(gl.FRAMEBUFFER, into);
    gl.viewport(0, 0, wide, tall);
    gl.useProgram(program);
    gl.uniform2f(at('size'), wide, tall);
    gl.uniform1f(at('time'), time + 20);
    gl.uniform1f(at('seed'), seed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, drawn);
    return [wide, tall];
  }
  function takePhoto(image) {
    gl.bindTexture(gl.TEXTURE_2D, photo);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    return sizeOf(image);
  }
  return {
    /** Dönen tuval bir sonraki çağrıya kadar geçerli. */
    draw(image, W, H, { look, move, flip, frame, tune = TUNE }) {
      if (lost) return null;
      const source = image.scene ? paintScene(image) : takePhoto(image);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (canvas.width !== W || canvas.height !== H) Object.assign(canvas, { width: W, height: H });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      const { program, at } = grade;
      gl.useProgram(program);
      gl.uniform2f(at('size'), W, H);
      gl.uniform2f(at('source'), ...source);
      gl.uniform2f(at('move'), move.x, move.y);
      gl.uniform4f(at('place'), move.zoom, move.turn, flip ? 1 : 0, move.split);
      gl.uniform1f(at('frame'), frame);
      gl.uniform1f(at('slide'), move.slide);
      gl.uniform1f(at('flash'), move.flash);
      gl.uniform1f(at('unit'), Math.max(1, Math.min(W, 1080) / 540));
      // Video ve görselde ilk satır üsttedir, çizilen sahnede altta.
      gl.uniform1i(at('upright'), image.scene ? 1 : 0);
      const of = (key) => (tune[key] ?? 0) / 100;
      gl.uniform4f(at('tone'), of('exposure'), of('contrast'), of('saturation'), of('hue'));
      gl.uniform4f(at('dust'), of('grain'), of('glow'), of('vignette'), of('lines'));
      gl.uniform2f(at('mood'), of('warmth'), of('soften'));
      gl.uniform1i(at('look'), LOOKS.findIndex(([id]) => id === look));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return canvas;
    },
    get lost() { return lost; },
    close() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}

function plainStage() {
  const canvas = new OffscreenCanvas(16, 16);
  const g = canvas.getContext('2d');
  return {
    lost: false,
    draw(image, W, H, { look, move, flip, tune = TUNE }) {
      Object.assign(canvas, { width: W, height: H });
      if (image.scene) {
        const glow = g.createRadialGradient(W * 0.6, H * 0.4, 0, W * 0.6, H * 0.4, W * 0.7);
        glow.addColorStop(0, '#56607a');
        glow.addColorStop(1, '#0a0b10');
        g.fillStyle = glow;
        g.fillRect(0, 0, W, H);
        return canvas;
      }
      const [w, h] = sizeOf(image);
      const scale = Math.max(W / w, H / h) * move.zoom;
      g.filter = `${PLAIN[look] === 'none' ? '' : PLAIN[look]} brightness(${2 ** ((tune.exposure ?? 0) / 62)}) contrast(${1 + (tune.contrast ?? 0) / 130}) saturate(${1 + (tune.saturation ?? 0) / 100}) hue-rotate(${(tune.hue ?? 0) * 1.8}deg)`;
      g.translate(W / 2 - move.x * W, H / 2 + move.y * H);
      g.scale(flip ? -scale : scale, scale);
      g.drawImage(image, -w / 2, -h / 2);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.filter = 'none';
      return canvas;
    },
    close() {},
  };
}
