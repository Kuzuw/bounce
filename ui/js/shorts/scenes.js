import { tx } from '../words.js';
/**
 * Hazır klip paketleri. Görüntüler dosya değil, ekran kartında o anda çizilen sahneler;
 * bu yüzden kimsenin telifi yok, uygulamayı büyütmez ve hiç tekrar etmez.
 *
 * Her sahne `vec3 scene(vec2 p, float t, float s)` yazar. p: y -1..1, x en-boya göre. s: 0,1,2 (açı).
 */
export const COMMON = `#version 300 es
precision highp float;
uniform vec2 size; uniform float time, seed;
out vec4 color;
#define R(a) mat2(cos(a), -sin(a), sin(a), cos(a))
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h22(vec2 p) { float n = h2(p); return vec2(n, h2(p + n + 7.3)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = .5, v = 0.; for (int i = 0; i < 5; i++) { v += a * noise(p); p = R(.6) * p * 2.03 + 17.; a *= .5; } return v; }
float line(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0., 1.)); }
/** Odak dışı ışık: ortası dolu, kenarı biraz parlak daire. */
float bokeh(vec2 p, float r) { float d = length(p) / r; return smoothstep(1., .9, d) * (.6 + .4 * smoothstep(.5, 1., d)); }
`;
export const MAIN = `
void main() {
  vec2 p = (gl_FragCoord.xy * 2. - size) / size.y;
  color = vec4(max(scene(p, time, seed), 0.), 1);
}`;

const SCENES = {
  yol: [tx('Gece yolu'), `
vec3 scene(vec2 p, float t, float s) {
  p.x += .03 * sin(t * .7); p.y += .012 * noise(vec2(t * 9., 1.));
  float horizon = .08; vec3 c = mix(vec3(.012, .016, .035), vec3(.075, .04, .035), exp(-abs(p.y - horizon) * 5.));
  float bend = s == 1. ? .5 : s == 2. ? -.35 : .12;
  float go = t * (s == 2. ? 26. : 17.);
  if (p.y < horizon) {
    float z = .55 / (horizon - p.y), x = (p.x - bend * .05 * z * .25) * z;
    float rough = noise(vec2(x * 9., (z + go) * 5.));
    vec3 road = vec3(.03, .032, .04) * (.6 + .6 * rough);
    float dash = smoothstep(.09, .05, abs(x)) * step(.45, fract((z + go) * .16));
    float edge = smoothstep(.1, .05, abs(abs(x) - 2.1));
    road += (dash + edge * .7) * vec3(.7, .62, .45) * exp(-z * .06) * .8;
    c = mix(road, c, smoothstep(6., 40., z));
  }
  for (int i = 0; i < 16; i++) {
    float side = mod(float(i), 2.) * 2. - 1., k = fract((float(i) * 5. - go) / 80.);
    float z = 1.2 + k * 78., fade = smoothstep(1., .85, k);
    vec2 at = vec2(bend * z * .012 + side * 2.9 / z, horizon + 2.6 / z);
    float r = .16 / z + .006;
    float d = length(p - at);
    c += vec3(1., .55, .2) * fade * (.02 * r / (d * d + r * r * .6) + smoothstep(r * 1.4, r, d));
    vec2 q = p - vec2(at.x, horizon - 1.5 / z);
    c += vec3(1., .5, .2) * fade * .35 * exp(-abs(q.x) * z * 2.2) * exp(-abs(q.y) * z * .7) * step(p.y, horizon);
  }
  for (int i = 0; i < 5; i++) {
    float k = fract(h1(float(i) + s * 9.) - t * (.16 + .05 * h1(float(i) + 3.))), z = 1.5 + k * 60.;
    vec2 at = vec2(bend * z * .012 - 1.15 / z, horizon - .42 / z);
    for (float e = -1.; e < 2.; e += 2.) {
      float d = length(p - at - vec2(e * .32 / z, 0)), r = .11 / z + .004;
      c += vec3(.85, .92, 1.) * smoothstep(1., .9, k) * (.035 * r / (d * d + r * r) + smoothstep(r, r * .6, d));
    }
    float z2 = 5. + 16. * h1(float(i) * 3.1) + 3. * sin(t * .4 + float(i));
    vec2 tail = vec2(bend * z2 * .012 + (.9 + .5 * h1(float(i))) / z2, horizon - .4 / z2);
    for (float e = -1.; e < 2.; e += 2.) { float d = length((p - tail - vec2(e * .3 / z2, 0)) * vec2(1, 1.4)), r = .08 / z2 + .003; c += vec3(1., .05, .03) * .06 * r / (d * d + r * r); }
  }
  if (s != 1.) return c;
  float dash = smoothstep(.0, .012, -.62 - .06 * p.x * p.x + .02 * sin(p.x * 3.) - p.y);
  float wheel = abs(length((p - vec2(-.75, -1.02)) * vec2(1., 1.05)) - .62);
  float dark = max(max(dash, smoothstep(.055, .04, wheel)), smoothstep(.02, .0, 1.5 - abs(p.x + p.y * .22) ));
  return mix(c, vec3(.008, .009, .012) + vec3(.05, .025, .012) * smoothstep(.05, .0, abs(wheel - .03)) * dark, dark);
}`],
  yagmur: [tx('Camda yağmur'), `
vec3 lights(vec2 p, float t, float s) {
  vec3 c = mix(vec3(.02, .025, .05), vec3(.05, .04, .06), p.y * .5 + .5);
  for (int i = 0; i < 40; i++) {
    float n = float(i) + s * 31.; vec2 at = vec2(h1(n) * 4.4 - 2.2, (h1(n + .3) + h1(n + .35)) * .8 - .95);
    at.x = mod(at.x + t * (h1(n + .7) - .4) * .22 + 2.2, 4.4) - 2.2;
    float r = .1 + .2 * h1(n + .5);
    vec3 tint = h1(n + .9) < .45 ? vec3(1., .5, .16) : h1(n + .9) < .7 ? vec3(1., .12, .1) : h1(n + .9) < .94 ? vec3(.45, .65, 1.) : vec3(.3, 1., .7);
    c += tint * bokeh(p - at, r) * (.22 + .6 * h1(n + .2)) * (.8 + .2 * sin(t * 2. + n));
  }
  return c;
}
vec3 drops(vec2 p, float t, float scale) {
  vec2 q = p * scale, cell = floor(q * vec2(1., .5)); float n = h2(cell);
  q.y += t * (.2 + .5 * h1(cell.x)) * step(.55, h1(cell.x + 4.)) * 1.6; cell = floor(q * vec2(1., .5)); n = h2(cell);
  vec2 f = (fract(q * vec2(1., .5)) - .5) * vec2(1., 2.), at = (h22(cell + .7) - .5) * vec2(.6, 1.2);
  float r = .1 + .2 * n * n, d = length((f - at) * vec2(1., .8));
  float drop = smoothstep(r, r * .7, d) * step(.35, n);
  return vec3((f - at) / r * drop, drop);
}
vec3 scene(vec2 p, float t, float s) {
  vec3 a = drops(p, t, 5.), b = drops(p + 3.1, t * .7, 9.), e = drops(p + 7.7, t * .2, 17.);
  vec2 bend = a.xy * a.z + b.xy * b.z * .7 + e.xy * e.z * .5; float wet = max(a.z, max(b.z, e.z));
  vec3 c = lights(p - bend * .75, t, s) * mix(.75, 1.5, wet);
  c += wet * .16 * smoothstep(.2, 1., dot(normalize(bend + 1e-4), vec2(-.5, .8))) * length(bend);
  return c * (.9 + .2 * noise(p * 3. + t * .1));
}`],
  tunel: [tx('Tünel'), `
vec3 scene(vec2 p, float t, float s) {
  p += vec2(.18 * sin(t * .4), .06 * cos(t * .5)); vec2 q = p; q.y += .15;
  float r = pow(pow(abs(q.x) * .8, 4.) + pow(abs(q.y), 4.), .25), z = .7 / max(r, .01), go = z + t * 7.;
  float a = atan(q.y, q.x); vec3 c = vec3(.045, .04, .035) * (.5 + noise(vec2(a * 6., go * 2.)));
  vec3 tint = s == 0. ? vec3(1., .62, .25) : s == 1. ? vec3(.5, .85, 1.) : vec3(1., .16, .12);
  float strip = smoothstep(.16, .05, abs(abs(a - 1.5708) - .72)), on = smoothstep(.28, .34, fract(go * .32)) * smoothstep(.75, .68, fract(go * .32));
  c += tint * strip * on * 2.2;
  float near = abs(abs(a - 1.5708) - .72);
  c += tint * exp(-near * 2.6) * (.25 + .55 * on) * .55;
  if (a < -.6 && a > -2.54) { float x = q.x / max(-q.y, .01); c = mix(c, vec3(.03) + tint * .22 * exp(-abs(abs(x) - .8) * 2.5) * (.4 + on), .8); c += vec3(.6) * smoothstep(.05, .02, abs(x)) * step(.5, fract(go * .3)); }
  c *= smoothstep(26., 3., z); c += tint * .9 * exp(-r * 7.);
  return c;
}`],
  sehir: [tx('Şehir silueti'), `
vec3 scene(vec2 p, float t, float s) {
  vec3 sky = mix(vec3(.3, .16, .12), vec3(.02, .028, .07), smoothstep(-.6, .7, p.y)); vec3 c = sky + .05 * fbm(p * 1.4 + t * .03) * vec3(1., .7, .6);
  if (s == 1.) c = mix(vec3(.08, .15, .19), vec3(.015, .024, .045), smoothstep(-.6, .7, p.y));
  for (int i = 0; i < 4; i++) {
    float l = float(i), scale = mix(9., 2.6, l / 3.), x = p.x * scale + t * (.05 + .09 * l) + l * 37. + s * 11.;
    float id = floor(x), top = -.55 + (.95 - .17 * l) * pow(h1(id + l * 9.), 1.6) + .1 * h1(id * 1.7);
    top += step(.86, h1(id + 5.)) * .16 * step(abs(fract(x) - .5), .06);
    float mask = smoothstep(.004, -.004, p.y - top); vec3 wall = sky * mix(.85, .05, l / 3.);
    vec2 w = vec2(fract(x) * mix(7., 15., l / 3.), p.y * scale * mix(3.4, 9., l / 3.)), g = fract(w), cell = floor(w) + id * 13.;
    float lit = step(mix(.62, .86, l / 3.), h2(cell + floor(t * .07 + h2(cell) * 5.) * .013)) * step(.25, g.x) * step(g.x, .75) * step(.3, g.y) * step(g.y, .78);
    vec3 warm = h2(cell + 3.) < .7 ? vec3(1., .66, .32) : vec3(.6, .8, 1.);
    c = mix(c, wall + warm * lit * mix(.5, .95, l / 3.) * step(p.y, top - .02), mask);
    c = mix(c, sky * 1.15, .13 * smoothstep(.2, -.8, p.y));
    float red = length(vec2((fract(x) - .5) / scale, p.y - top)); c += vec3(1., .06, .04) * .0006 / (red * red + .0004) * step(.72, h1(id + 2.)) * step(.5, fract(t * .6 + h1(id)));
  }
  return c;
}`],
  tren: [tx('Tren camı'), `
float tree(vec2 p, float id) {
  float x = fract(p.x) - .5, h = .3 + .6 * h1(id), trunk = smoothstep(.035, .02, abs(x + .05 * sin(p.y * 6. + id))) * step(p.y, h);
  vec2 q = vec2(x, p.y - h); float leaf = length(q * vec2(.95, mix(.55, 1.1, h1(id + 3.)))) + .5 * (fbm(p * 5.) - .5);
  return max(max(trunk, smoothstep(.42, .36, leaf)), smoothstep(.02, -.02, p.y - .16 - .3 * fbm(p * vec2(2., 0.))));
}
vec3 scene(vec2 p, float t, float s) {
  p.y += .01 * noise(vec2(t * 13., 2.)); vec3 low = s == 1. ? vec3(.55, .62, .72) : vec3(1., .5, .2), up = s == 1. ? vec3(.2, .26, .36) : vec3(.18, .14, .3);
  vec3 c = mix(low, up, smoothstep(-.35, .85, p.y + .25 * fbm(vec2(p.x + t * .05, p.y * 3.))));
  vec2 sun = vec2(.45, -.02); c += low * .9 * exp(-length(p - sun) * 3.) + step(length(p - sun), .1) * vec3(1., .85, .6) * step(s, .5);
  float hill = -.28 + .22 * fbm(vec2(p.x * .8 + t * .25, 3.)); c = mix(c, up * .55 + low * .12, smoothstep(.01, -.01, p.y - hill));
  for (int i = 0; i < 3; i++) {
    float l = float(i), scale = mix(2.6, .75, l / 2.), sp = mix(1.4, 6., l / 2.), m = 0.;
    for (int k = 0; k < 5; k++) { vec2 q = vec2(p.x * scale + (t + float(k) * .006) * sp + l * 9., (p.y + .8 + .14 * l) * scale * .85); m += tree(q, floor(q.x) + l * 31.) * step(.2, h1(floor(q.x) + l * 7. + s)); }
    c = mix(c, up * mix(.35, .02, l / 2.), m / 5.);
  }
  c = mix(c, vec3(.012), smoothstep(-.78, -.92, p.y + .05 * noise(vec2(p.x * 3. + t * 9., 1.))));
  float wire = p.y - .52 + .1 * pow(fract(p.x * .35 + t * 1.1) * 2. - 1., 2.) * -1.; c *= 1. - .8 * smoothstep(.008, .003, abs(wire));
  vec2 pole = vec2(fract(p.x * .35 + t * 1.1) - .5, p.y); c = mix(c, vec3(.01), smoothstep(.022, .008, abs(pole.x)) * .85);
  return c;
}`],
  deniz: [tx('Gece denizi'), `
float wave(vec2 q, float t) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * (1. - abs(sin(q.x + 1.7 * noise(q + t * .4)) )); q = R(.9) * q * 1.75 + t * .35; a *= .52; } return v; }
vec3 scene(vec2 p, float t, float s) {
  p.y += .02 * sin(t * .6); float horizon = s == 1. ? .45 : .12; vec3 tone = s == 2. ? vec3(1., .45, .25) : vec3(.62, .75, 1.);
  vec2 moon = vec2(.35, horizon + .42); float md = length(p - moon);
  vec3 sky = mix(tone * .16, vec3(.01, .014, .03), smoothstep(horizon, 1.1, p.y)); float cloud = fbm(vec2(p.x * 1.3 + t * .04, p.y * 3.2));
  sky += tone * (.12 * exp(-md * 2.2) + smoothstep(.115, .105, md)) * mix(1., .25, smoothstep(.45, .7, cloud)); sky = mix(sky, tone * .1 * cloud, smoothstep(.45, .8, cloud) * .6);
  if (p.y > horizon) return sky;
  float z = .5 / (horizon - p.y + .008); vec2 q = vec2(p.x * z, z) * 2.2; float e = .02 * z + .01;
  float a = wave(q, t), b = wave(q + vec2(e, 0), t), d = wave(q + vec2(0, e), t); vec3 n = normalize(vec3((a - b) / e * .3, 1., (a - d) / e * .3));
  vec3 view = normalize(vec3(p.x, p.y - horizon - .02, -1.)), ref = reflect(view, n); vec3 l = normalize(vec3(.33, .4, -1.));
  float glint = pow(max(dot(ref, l), 0.), 90.) * 2.4 + pow(max(dot(ref, l), 0.), 9.) * .22; float fres = pow(1. - max(dot(-view, n), 0.), 4.);
  vec3 c = tone * (.012 + .13 * fres) + tone * glint + vec3(.5) * smoothstep(.93, 1.15, a) * .12 * exp(-z * .12);
  return mix(c, tone * .15, smoothstep(9., 45., z));
}`],
  duman: [tx('Duman'), `
vec3 scene(vec2 p, float t, float s) {
  t = t * .35 + s * 40.; p *= 1.1; p.y -= t * .25;
  vec2 q = vec2(fbm(p * 1.2 + t * .3), fbm(p * 1.2 - t * .25 + 5.)); vec2 r = vec2(fbm(p + 2.6 * q + t * .2), fbm(p + 2.6 * q + 8.));
  float f = fbm(p * 1.1 + 3. * r), g = fbm(p * 1.1 + 3. * r + vec2(.06, .08)); float light = clamp((f - g) * 9. + .5, 0., 1.);
  float body = smoothstep(.33, .8, f); return vec3(.95, .97, 1.) * (body * (.22 + 1.1 * light) + .35 * pow(body, 3.));
}`],
  karga: [tx('Kargalar'), `
float bird(vec2 p, float beat, float size) {
  p /= size; float soft = .012 / size + .004, flap = sin(beat), open = 1. - .38 * abs(flap) - .1 * flap;
  float body = length(p * vec2(1., 3.1)) - .15; body = min(body, length((p - vec2(.15, .0)) * vec2(1., 1.2)) - .045); body = min(body, max(abs(p.y) - .012 - .045 * smoothstep(-.12, -.27, p.x), abs(p.x + .18) - .1));
  body = min(body, max(abs(p.y) - .02 * (1. - smoothstep(.17, .235, p.x)), abs(p.x - .2) - .035));
  float u = abs(p.y) / (.52 * open), lead = .09 + .1 * sin(u * 3.) - .3 * u * u, wide = mix(.19, .15, u) * (1. - smoothstep(.93, 1., u)), notch = .1 * smoothstep(.5, .95, u) * abs(sin(p.y * 62.));
  float wing = max(max(p.x - lead, lead - wide + notch - p.x), u - 1.); return smoothstep(soft, -soft, min(body, wing));
}
vec3 scene(vec2 p, float t, float s) {
  float cloud = fbm(p * 1.3 + vec2(t * .12, s * 4.)); vec3 c = vec3(.93 - .55 * cloud * cloud - .1 * length(p));
  for (int i = 0; i < 21; i++) {
    float n = float(i) + s * 23., z = pow(h1(n + .4), 2.6), size = mix(.17, 1.1, z), sp = mix(.25, 1.1, z), way = s == 2. ? -1. : 1.;
    vec2 at = vec2((mod(h1(n) * 6. + t * sp, 6.) - 3.) * way, (h1(n + .8) - .5) * 1.9 + .1 * sin(t * 1.1 + n)); float a = .5 * sin(n * 4.) + .16 * sin(t * .8 + n); vec2 q = p - at; q.x *= way;
    c = mix(c, vec3(.015 + .3 * (1. - z) * (1. - z)), bird(R(a) * q, t * mix(11., 6., z) + n * 3., size));
  }
  return c;
}
`],
  konser: [tx('Konser'), `
vec3 scene(vec2 p, float t, float s) {
  vec3 tint = s == 0. ? vec3(1., .12, .1) : s == 1. ? vec3(.35, .55, 1.) : vec3(1., .9, .8); vec3 c = tint * .03;
  float haze = .45 + .9 * fbm(vec2(p.x * 1.5 - t * .25, p.y * 1.5 + t * .1)); float hit = pow(fract(-t * (s == 2. ? 3.2 : 1.55)), 3.);
  for (int i = 0; i < 7; i++) {
    float n = float(i); vec2 at = vec2((n - 3.) * .52, 1.02); float a = .55 * sin(t * (.5 + .1 * n) + n * 1.9) + .15 * (3. - n);
    vec2 d = vec2(sin(a), -cos(a)), q = p - at; float along = dot(q, d), off = abs(q.x * d.y - q.y * d.x);
    float beam = exp(-pow(off / (.03 + .1 * max(along, 0.)), 2.)) * step(0., along) / (1. + along * 1.3);
    c += tint * beam * haze * (.35 + .75 * hit) + tint * .004 / (dot(q, q) + .003);
  }
  c += tint * hit * .16 * haze + vec3(1.) * .12 * exp(-pow(length(p * vec2(.5, 1.) - vec2(0., .1)) * 1.6, 2.)) * hit;
  for (int l = 0; l < 3; l++) {
    float k = float(l), scale = mix(5.5, 2.2, k / 2.), x = p.x * scale + k * 7.3 + s * 5., m = 0.;
    for (float o = -1.; o < 2.; o++) {
      float id = floor(x) + o, bob = .05 * abs(sin(t * 4.9 + h1(id) * 1.2)) + .16 * h1(id + k * 3.); vec2 q = vec2(x - id - .5 + .25 * (h1(id + 2.) - .5), (p.y + .84 - .06 * (2. - k) - bob) * scale);
      m = max(m, smoothstep(.27, .24, length(q * vec2(1.12, .92)))); m = max(m, smoothstep(.04, 0., length(max(abs(q - vec2(0., -.95)) - vec2(.3, .5), 0.)) - .16));
      if (h1(id + k * 11.) > (l == 2 ? .8 : .58)) { float w = .09 * sin(t * 4.9 + id); vec2 e = vec2(.36, .35), f = vec2(.3 + w, .98); m = max(m, smoothstep(.02, -.02, line(q, vec2(.32, -.5), e) - .085)); m = max(m, smoothstep(.02, -.02, line(q, e, f) - .07)); m = max(m, smoothstep(.13, .1, length(q - f - vec2(0., .06)))); if (h1(id) > .8) { vec2 b = abs(q - f - vec2(0., .2)) - vec2(.09, .15); m = max(m, step(max(b.x, b.y), 0.)); } }
    }
    c = mix(c, tint * mix(.035, .0, k / 2.) * (1. + 2. * hit), m);
  }
  return c;
}`],
  firtina: [tx('Fırtına'), `
vec3 scene(vec2 p, float t, float s) {
  float beat = floor(t * 1.1 + s * 3.), f = fract(t * 1.1 + s * 3.), go = step(.42, h1(beat + 1.)), flash = go * exp(-f * 6.) * (.55 + .45 * step(.4, fract(f * 13.)));
  vec2 q = vec2(p.x + t * .07, p.y * 1.7); float a = fbm(q * 1.3 + fbm(q * 1.5 + t * .05) * 1.4), b = fbm(q * 1.3 + fbm(q * 1.5 + t * .05) * 1.4 + vec2(.05, .12));
  float at = h1(beat) * 2.2 - 1.1; vec3 c = vec3(.17, .19, .24) * (.3 + 1.25 * a) + vec3(.12) * clamp((a - b) * 6., -1., 1.);
  c += vec3(.7, .78, 1.) * flash * a * 1.5 * exp(-abs(p.x - at) * .9);
  float x = at, w = 9.; for (int i = 0; i < 5; i++) { float k = exp2(float(i)); x += (noise(vec2(p.y * 2.2 * k + beat * 7., float(i))) - .5) * .5 / k; } w = abs(p.x - x);
  float branch = abs(p.x - x - (.35 - p.y) * .45 * step(p.y, .35) - (noise(vec2(p.y * 9., beat)) - .5) * .12); float bolt = go * step(f, .3) * step(-.9, p.y);
  c += vec3(.85, .9, 1.) * bolt * (.006 / (w + .003) + .0022 / (branch + .004) * step(p.y, .35) * step(-.1, p.y));
  float land = -.86 + .1 * fbm(vec2(p.x * 2. + s * 9., 2.)) + .03 * noise(vec2(p.x * 26., 1.)); return mix(c, vec3(.004), smoothstep(.006, -.006, p.y - land));
}`],
  cicek: [tx('Kır çiçekleri'), `
vec3 scene(vec2 p, float t, float s) {
  vec3 low = s == 1. ? vec3(.72, .8, .62) : s == 2. ? vec3(.95, .55, .5) : vec3(1., .6, .24), up = s == 1. ? vec3(.3, .42, .4) : s == 2. ? vec3(.24, .24, .42) : vec3(.36, .24, .27);
  vec2 sun = vec2(s == 1. ? .7 : -.45, .2); float far = fbm(vec2(p.x * 2.2 + s * 7., p.y * 5.)); vec3 c = mix(low, up, smoothstep(-.35, 1., p.y + .2 * far)) * .75; c += low * (.8 * exp(-length(p - sun) * 2.3) + .5 * exp(-length(p - sun) * 7.));
  c = mix(c, up * .4 + low * .18, smoothstep(.12, -.12, p.y + .38 - .16 * fbm(vec2(p.x * 1.4 + s * 5., 1.))) * .75);
  for (int l = 0; l < 4; l++) for (int i = 0; i < 15; i++) {
    float k = float(l), n = float(i) + k * 17. + s * 71., size = mix(.45, 1.7, k / 3.), soft = l == 3 ? .075 : l == 2 ? .012 : l == 1 ? .006 : .02;
    float x = (h1(n) - .5) * 4.4, h = -.95 + (.25 + .85 * h1(n + .2)) * mix(.75, 1.15, k / 3.), sway = .09 * sin(t * 1.1 + x * 1.6) + .03 * sin(t * 3.4 + n), lean = .16 * (h1(n + .6) - .5);
    float y = clamp((p.y + 1.1) / (h + 1.1), 0., 1.2); vec2 top = vec2(x + sway * 1.5 + lean, h); float stem = abs(p.x - x - (sway * 1.5 + lean) * y * y) - .0045 * size * (1.4 - y);
    vec3 ink = mix(up * .32 + low * .06, vec3(.012, .01, .012), k / 3.); float m = smoothstep(soft + .003, 0., stem) * smoothstep(.0, -.02, p.y - h); float blade = abs(p.x - x - .13 - (sway * 2.2 + lean * 3.) * y * y) - .016 * size * (1. - y); m = max(m, smoothstep(soft * (1.1 - y) + .004, 0., blade) * step(y, 1.));
    c = mix(c, ink, m * (l == 3 ? .8 : .95)); if (h1(n + .9) < .42) continue;
    vec2 q = R(sway * 3. + lean * 4.) * (p - top) / size; float a = atan(q.x, q.y); float cup = length((q - vec2(0., .035)) * vec2(1., 1.25)) - .072 - .011 * sin(a * 3. + n) - .006 * sin(a * 7. + n * 2.); float seed = length(q + vec2(0., .012)) - .02;
    float rim = smoothstep(-.06, .0, cup), f = smoothstep(soft / size + .006, 0., cup); vec3 petal = (s == 1. ? vec3(.92, .9, .8) : vec3(.78, .1, .05)) * mix(.32, 1.15, rim) * (.55 + .7 * exp(-length(top - sun) * .9)); c = mix(c, mix(petal, ink, l == 3 ? .7 : .12), f * .96); c = mix(c, ink * .5, smoothstep(soft / size + .006, 0., seed) * .9);
  }
  return c;
}
`],
  kar: [tx('Karda sokak lambası'), `
vec3 scene(vec2 p, float t, float s) {
  vec2 lamp = s == 1. ? vec2(-.7, .55) : vec2(.4, .42); vec3 tint = s == 2. ? vec3(.7, .85, 1.) : vec3(1., .66, .32); vec2 q = p - lamp; float d = length(q);
  vec3 c = vec3(.035, .042, .066) * (1.3 - .4 * p.y) + tint * (.05 / (d + .12) * .5 + .0016 / (d * d + .0012)); float cone = smoothstep(.95, .2, abs(atan(q.x, -q.y))) * exp(-d * 1.1); c += tint * cone * .5 * (.7 + .5 * fbm(p * 2. + t * .2));
  float ground = -.62 + .05 * fbm(vec2(p.x * 1.5, s)); if (p.y < ground) c = mix(vec3(.05, .06, .085), tint * .6, exp(-abs(p.x - lamp.x) * 1.5) * .75) * (.75 + .3 * noise(vec2(p.x * 7., p.y * 30.)));
  float post = smoothstep(.014, .009, abs(p.x - lamp.x - .13)) * step(p.y, lamp.y + .1) * step(ground, p.y + .03); post = max(post, smoothstep(.012, .006, line(p, lamp + vec2(.13, .1), lamp + vec2(0., .06))));
  for (int i = 0; i < 4; i++) { float x = lamp.x + (float(i) < 2. ? -1.05 - .95 * float(i) : .75 + .9 * (float(i) - 2.)), y = p.y - ground; float tr = abs(p.x - x) - .035 * (1.3 - y); for (float k = 1.; k < 6.; k++) tr = min(tr, line(vec2(abs(p.x - x), y), vec2(0., .22 * k), vec2(.42 - .05 * k, .22 * k + .3)) - .009); c = mix(c, vec3(.008, .01, .016), smoothstep(.008, 0., tr) * step(0., y) * .9); }
  c = mix(c, vec3(.006), post);
  for (int l = 0; l < 6; l++) { float k = float(l), sc = mix(16., 2.4, k / 5.); vec2 u = p * sc + vec2(t * .5 * sin(k) + .3 * sin(t + k), t * (2.6 + k * .35)); vec2 id = floor(u), f = fract(u) - .5 - (h22(id + k * 9.) - .5) * .7; float r = mix(.09, .13, h2(id)); c += (vec3(.05) + tint * (.12 + 1.3 * cone + .22 * exp(-d * 1.4))) * smoothstep(r, l > 3 ? 0. : r * .3, length(f)) * step(.45, h2(id + 5.)) * (l > 3 ? .5 : 1.); }
  return c;
}`],
  yildiz: [tx('Yıldızlar'), `
vec3 scene(vec2 p, float t, float s) {
  vec3 c = mix(vec3(.05, .055, .1), vec3(.006, .008, .02), smoothstep(-.8, .8, p.y)); vec2 q = R(t * .035 + s) * (p - vec2(.2, -.9));
  float band = exp(-pow((q.x * .8 + q.y * .5 + .3 * fbm(q * 1.3) - .5) * 2.1, 2.)); float dust = fbm(q * 3.2); c += band * (vec3(.24, .2, .3) * dust + vec3(.2, .13, .1) * pow(fbm(q * 5. + 3.), 2.)) * smoothstep(.35, .6, dust + .15);
  for (int l = 0; l < 4; l++) { float k = float(l), sc = 7. + k * 9.; vec2 u = q * sc, id = floor(u), f = fract(u) - .5 - (h22(id + k * 5.) - .5) * .8; float b = pow(h2(id + k), 9.) * (1.4 + band * 2.), tw = .7 + .3 * sin(t * 5. + h2(id) * 40.); c += mix(vec3(.7, .8, 1.), vec3(1., .85, .65), h2(id + 3.)) * b * tw * .0034 / (dot(f, f) + .0016); }
  float m = fract(t * .27 + s * .3); vec2 a = vec2(1.4, .9) - vec2(2.4, 1.1) * m; c += vec3(.9, .95, 1.) * smoothstep(.012, 0., line(p, a, a + vec2(.42, .19))) * smoothstep(.0, .42, .42 - length(p - a)) * smoothstep(.0, .1, m) * smoothstep(.5, .3, m) * 1.4;
  float land = -.92 + .34 * fbm(vec2(p.x * .9 + s * 5., 1.)) + .05 * fbm(vec2(p.x * 9., 4.)); return mix(c, vec3(.004, .005, .01), smoothstep(.006, -.006, p.y - land));
}`],
  ekran: [tx('Karıncalı ekran'), `
vec3 scene(vec2 p, float t, float s) {
  vec2 q = p * (1. + .07 * dot(p, p)); float f = floor(t * 24.); float row = floor(q.y * 120.); q.x += .05 * (h2(vec2(row, f)) - .5) * step(.93, h2(vec2(floor(q.y * 14.), f))) * 5.;
  float n = h2(floor(q * vec2(95., 120.)) + f * 3.7), roll = fract(q.y * .5 + t * .45); float v = mix(.18, .85, n) * (.65 + .5 * smoothstep(.1, 0., abs(roll - .5)));
  float shape = 0.; if (s > 0.) { vec2 u = q + vec2(.12 * sin(t * 1.3), 0.); float head = length((u - vec2(0., .12)) * vec2(1.2, 1.)) - .36, body = length((u - vec2(0., -1.05)) * vec2(.8, 1.)) - .62; shape = smoothstep(.12, -.08, min(head, body)); }
  v = mix(v, v * .3, shape); vec3 c = vec3(v) * mix(vec3(.8, .92, 1.), vec3(1., .85, .75), h2(floor(q * 60.) + f)); c *= 1.15 + .3 * sin(q.y * 380.);
  return c * smoothstep(1.98, 1.8, abs(q.x)) * smoothstep(1.12, .98, abs(q.y));
}`],
  ates: [tx('Ateş'), `
vec3 scene(vec2 p, float t, float s) {
  vec2 q = vec2(p.x * 1.5 + s * 9., p.y * .75 - t * 1.5); float w = fbm(q * 1.4 + vec2(0., t * .3)), f = fbm(vec2(q.x * 1.7 + w * .9, q.y * 1.3) + w), h = (p.y + 1.05) * .62;
  float v = clamp(f * 1.75 - h * (1.05 + .35 * abs(p.x)), 0., 1.); vec3 c = vec3(1.7, .62, .13) * pow(v, 1.25) + vec3(1., .8, .45) * pow(v, 4.) * 1.6;
  for (int i = 0; i < 46; i++) { float n = float(i) + s * 50., k = fract(h1(n) + t * (.18 + .3 * h1(n + .3))); vec2 at = vec2((h1(n + .6) - .5) * 3.6 + .22 * sin(k * 7. + n) + .25 * k * sin(n), -1.05 + 2.3 * k); vec2 d = (p - at) * vec2(1.3, .75); float r = .0022 + .006 * pow(h1(n + .1), 4.); c += vec3(1., .45, .12) * (1. - k) * r * .11 / (dot(d, d) + r * r * 1.6) * .5; }
  return c;
}`],
  su: [tx('Su ışığı'), `
float web(vec2 p, float t) { float v = 1.; for (int i = 0; i < 3; i++) { vec2 q = R(float(i) * 1.1) * p * (1. + .35 * float(i)) + vec2(t * .2, t * .13 * float(i)) + .35 * vec2(noise(p * 2. + t * .6), noise(p * 2. - t * .5 + 7.)); vec2 id = floor(q), f = fract(q); float a = 9., b = 9.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 g = vec2(x, y), o = .5 + .45 * sin(t * .9 + 6.28 * h22(id + g)); float d = length(g + o - f); if (d < a) { b = a; a = d; } else b = min(b, d); } v *= mix(1., smoothstep(0., .34, b - a), .82); } return 1. - v; }
vec3 scene(vec2 p, float t, float s) {
  vec2 q = s == 1. ? vec2(p.x, 1.) * 1.5 / max(1.25 - p.y, .1) + vec2(0., p.y) : p * 1.7 + s; q += .05 * vec2(sin(q.y * 5. + t * 1.6), cos(q.x * 5. + t * 1.3)); float a = web(q * 1.3, t);
  vec3 c = mix(vec3(.0, .1, .17), vec3(.03, .33, .42), .5 + .5 * p.y) * .75 + vec3(.6, .9, .9) * pow(a, 6.) * .7 + vec3(.08, .24, .28) * a * .3;
  vec2 g = abs(fract(q * 1.6) - .5); c *= 1. - .22 * smoothstep(.47, .49, max(g.x, g.y)); return c;
}`],
  koridor: [tx('Boş koridor'), `
vec3 scene(vec2 p, float t, float s) {
  p += vec2(.035 * sin(t * 1.7), .025 * abs(sin(t * 3.4))); p = R(.02 * sin(t * 1.7)) * p; vec3 d = normalize(vec3(p, 1.75)), o = vec3(.1 * sin(t * .8), -.1, t * 1.5);
  vec2 side = (sign(d.xy) * vec2(1.05, .95) - o.xy) / d.xy; float k = min(side.x, side.y); vec3 h = o + d * k; bool wall = side.x < side.y;
  float cell = floor(h.z / 4.), z = fract(h.z / 4.) * 4. - 2., flick = 0., lit = 0.;
  for (float i = -1.; i < 2.; i++) { float n = cell + i, on = mix(1., .2 + .8 * step(.4, noise(vec2(t * 17., n))), step(.6, h1(n + 7.))) * (1. - .95 * step(.74, h1(n + s * 3.))); float gap = length(vec3(h.x, h.y - .92, z - i * 4.)); lit += on * 1.5 / (.3 + gap * gap); if (i == 0.) flick = on; }
  vec3 tint = s == 1. ? vec3(1., .2, .14) : s == 2. ? vec3(1., .82, .5) : vec3(.72, .95, .86); vec3 base = wall ? vec3(.5, .5, .46) : h.y < 0. ? vec3(.24, .22, .2) : vec3(.55); base *= .78 + .35 * fbm(vec2(h.z * 1.4, (wall ? h.y : h.x) * 1.6));
  if (wall) { base *= h.y < -.15 ? .62 : 1.; float door = step(abs(z), .52) * step(h.y, .5); base = mix(base, vec3(.16, .11, .08), door); base *= 1. - .7 * smoothstep(.05, .0, abs(abs(z) - .54)) * step(h.y, .54); }
  if (!wall && h.y < 0.) { vec2 g = fract(h.xz * 1.4); base *= .62 + .38 * step(.03, min(g.x, g.y)) + .1 * step(.5, fract((floor(h.x * 1.4) + floor(h.z * 1.4)) * .5)); }
  vec3 c = base * tint * (lit + .05);
  if (!wall && h.y > 0.) c += tint * flick * 1.7 * step(abs(h.x), .2) * step(abs(z), .55);
  if (!wall && h.y < 0.) c += tint * flick * .13 * exp(-abs(h.x) * 5.) * smoothstep(2., 0., abs(z)) * 3.;
  c *= exp(-k * .075); float man = 9.; if (s == 1.) { vec2 q = (p - vec2(0., -.03)) * 7.; man = min(length(q - vec2(0., .72)) - .2, length(max(abs(q - vec2(0., -.05)) - vec2(.2, .5), 0.)) - .1); } return mix(c, vec3(.002), smoothstep(.05, -.02, man));
}`],
};

export const PACKS = [
  ['gece', tx('Gece sürüşü'), ['yol', 'yagmur', 'tunel', 'sehir']],
  ['karanlik', tx('Karanlık'), ['karga', 'koridor', 'duman', 'firtina', 'ekran']],
  ['ruya', tx('Rüya'), ['deniz', 'cicek', 'su', 'yildiz', 'tren']],
  ['sahne', tx('Sahne'), ['konser', 'ates', 'kar', 'duman']],
];
export const sceneName = (id) => SCENES[id]?.[0];
export const sceneSource = (id) => COMMON + SCENES[id][1] + MAIN;

/** Paketteki sahneler normal klip gibi davranır; `frames` yok, kareyi `gl.js` çizer. */
export const sceneClip = (id) => ({
  id: `sahne:${id}`, name: sceneName(id), scene: id,
  segments: [0, 1, 2].map((seed) => ({ start: 0, length: 60, seed })),
});
