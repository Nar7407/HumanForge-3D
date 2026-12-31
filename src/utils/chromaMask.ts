/**
 * Pure color classification helpers for exporting chroma-key (#00FF00) bust meshes
 * compatible with the vibegameengine/mesh-2-hair WebGPU pipeline.
 */

export const CHROMA_KEY_RGB: [number, number, number] = [0, 255, 0];

/**
 * Classifies an RGB pixel/vertex color (0..255 sRGB) as likely human skin/neck
 * versus dark hair, eyebrows, beard, or eyes that must remain intact.
 */
export function isLikelySkinRgb(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;

  // Preserve very dark regions (hair, eyebrows, beard, pupils, eyelashes)
  if (luma < 52) return false;

  // Preserve already-saturated cool colors (e.g., blue eyes, teal accents)
  if (b > r + 14) return false;

  // Convert to YCbCr skin-tone cluster (works across broad light-to-deep skin tones)
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const inSkinCluster = cb >= 74 && cb <= 130 && cr >= 130 && cr <= 178;

  // Moderate saturation warmth check so bright studio gray backdrop isn't masked falsely
  const isWarm = r >= g && r >= b && max - min >= 16;

  return inSkinCluster && isWarm;
}

/**
 * Returns a copy of RGBA pixel buffer where skin/neck pixels are replaced with
 * pure chroma-key green (#00FF00) while hair, brows, beard, and eyes stay intact.
 */
export function applyChromaKeyMaskToRgba(
  source: Uint8ClampedArray | number[],
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(source.length);
  for (let i = 0; i < source.length; i += 4) {
    const r = source[i];
    const g = source[i + 1];
    const b = source[i + 2];
    const a = source[i + 3] ?? 255;

    if (a > 16 && isLikelySkinRgb(r, g, b)) {
      out[i] = CHROMA_KEY_RGB[0];
      out[i + 1] = CHROMA_KEY_RGB[1];
      out[i + 2] = CHROMA_KEY_RGB[2];
      out[i + 3] = a;
    } else {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
      out[i + 3] = a;
    }
  }
  return out;
}

/**
 * Returns linear [0..1] RGB replacement when vertex-coloring a mesh for chroma-key export.
 * Converts incoming linear vertex color to sRGB before skin-cluster classification.
 */
export function chromaMaskLinearVertexColor(
  linR: number,
  linG: number,
  linB: number,
): [number, number, number] {
  const toSrgbByte = (c: number) => {
    const clamped = Math.max(0, Math.min(1, c));
    const srgb = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return Math.round(srgb * 255);
  };
  if (isLikelySkinRgb(toSrgbByte(linR), toSrgbByte(linG), toSrgbByte(linB))) {
    return [0, 1, 0];
  }
  return [linR, linG, linB];
}
