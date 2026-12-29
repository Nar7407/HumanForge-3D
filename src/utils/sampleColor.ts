import { averageRegionColor } from './studioLogic';

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image for analysis.'));
    img.src = src;
  });
}

/**
 * Samples dominant hair color from the upper-center crown region of a portrait photo.
 */
export async function sampleHairColorFromPhoto(src: string): Promise<string> {
  const img = await loadImageElement(src);
  const canvas = document.createElement('canvas');
  const w = 160;
  const h = 200;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '#2d231c';
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const lums: Array<{ l: number; r: number; g: number; b: number }> = [];
  for (let y = Math.floor(0.11 * h); y < Math.floor(0.22 * h); y++) {
    for (let x = Math.floor(0.32 * w); x < Math.floor(0.68 * w); x++) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const l = r * 0.299 + g * 0.587 + b * 0.114;
      if (l < 115) lums.push({ l, r, g, b });
    }
  }
  if (lums.length > 20) {
    lums.sort((a, b) => a.l - b.l);
    const take = Math.max(10, Math.floor(lums.length * 0.4));
    let sr = 0;
    let sg = 0;
    let sb = 0;
    for (let k = 0; k < take; k++) {
      sr += lums[k].r;
      sg += lums[k].g;
      sb += lums[k].b;
    }
    const toHex = (n: number) =>
      Math.max(0, Math.min(255, Math.round(n / take)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(sr)}${toHex(sg)}${toHex(sb)}`;
  }
  return averageRegionColor(data, w, h, 0.36, 0.11, 0.64, 0.21);
}

/**
 * Samples neutral skin tone from the mid-cheek / forehead zone of a portrait photo.
 */
export async function sampleSkinColorFromPhoto(src: string): Promise<string> {
  const img = await loadImageElement(src);
  const canvas = document.createElement('canvas');
  const w = 160;
  const h = 200;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '#d7a98f';
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  return averageRegionColor(data, w, h, 0.42, 0.3, 0.58, 0.39);
}
