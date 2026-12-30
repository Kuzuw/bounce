/** Koyu zeminde siyah, açık zeminde beyaz site simgesi görünmez; onlara zıt renkte bir altlık konur (browser.css). */
export function lift(face) {
  const image = face.querySelector('img');
  image?.decode().then(() => {
    const canvas = new OffscreenCanvas(16, 16), g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0, 16, 16);
    const { data } = g.getImageData(0, 0, 16, 16);
    let sum = 0, seen = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 60) { seen++; sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; }
    // Dolu bir kare zaten kendi zeminiyle gelir.
    const loose = seen > 0 && seen < 230;
    face.classList.toggle('inky', loose && sum / seen < 52);
    face.classList.toggle('milky', loose && sum / seen > 225);
  }).catch(() => {});
  return face;
}
