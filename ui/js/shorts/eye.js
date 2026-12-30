/** Kareye bakıp karar vermek için küçük kopya: ışık, hareket, benzerlik. Kendisi bir şey çizmez. */
export const [W, H] = [32, 18];
const small = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
export function look(frame) {
  small.drawImage(frame, 0, 0, W, H);
  return small.getImageData(0, 0, W, H).data;
}
export const luma = (data, i) => data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;

export function difference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
  return sum / (W * H * 3);
}

/** Tek karenin ışığı: ortalama, yayılım, karanlık ve bembeyaz noktaların payı. */
export function lightOf(data) {
  let sum = 0, square = 0, dark = 0, white = 0;
  const count = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const value = luma(data, i);
    sum += value;
    square += value * value;
    dark += value < 16;
    white += value > 222;
  }
  const mean = sum / count;
  return { mean, spread: Math.sqrt(Math.max(0, square / count - mean * mean)), dark: dark / count, white: white / count };
}

/** Görüntünün parmak izi: 8 x 3 gözün ışığı ve rengi. Birbirine benzeyen iki çekim art arda düşmesin diye. */
export function printOf(data) {
  const out = new Array(48).fill(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, cell = Math.floor(y / 6) * 8 + Math.floor(x / 4);
    out[cell] += luma(data, i);
    out[24 + cell] += data[i] - data[i + 2];
  }
  return out.map((value) => Math.round(value / 24));
}
export function sign(segment) {
  if (!segment.print && segment.frames?.[0]) segment.print = printOf(look(segment.frames[0]));
  return segment;
}
