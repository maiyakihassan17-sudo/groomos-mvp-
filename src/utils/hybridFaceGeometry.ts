import type { FaceShape } from '../types/groomos.ts';

export type StencilOption = FaceShape | 'Off';

export type HeadwearFramingCue = 'hijab' | 'durag' | 'cap' | 'braids' | 'beard';

export interface LightingFramingReport {
  status: 'good' | 'dim' | 'backlit' | 'off_center';
  brightnessScore: number; // 0..1
  contrastScore: number; // 0..1
  framingScore: number; // 0..1
  headline: string;
  tip: string;
  needsRetakeHint: boolean;
}

export interface BlendedShapeLean {
  shape: FaceShape;
  pct: number; // integer 0..100, group sums to 100
}

export interface FacialRatioInput {
  foreheadWidth?: number;
  cheekboneWidth?: number;
  jawWidth?: number;
  faceLength?: number;
}

export const STENCIL_OPTIONS: readonly StencilOption[] = [
  'Off',
  'Oval',
  'Round',
  'Square',
  'Diamond',
  'Heart',
  'Oblong',
] as const;

export const HEADWEAR_CUE_META: Record<
  HeadwearFramingCue,
  { label: string; guidance: string; ratioNote: string }
> = {
  hijab: {
    label: 'Hijab',
    guidance: 'Keep forehead-to-chin arc uncovered and centered inside the stencil.',
    ratioNote: 'Crown covered — jawline and cheekbone proportions drive your match.',
  },
  durag: {
    label: 'Durag',
    guidance: 'Slightly lower the front tie so your brow line stays visible.',
    ratioNote: 'Hairline flat — temple width reads clean; focus on taper & beard balance.',
  },
  cap: {
    label: 'Cap',
    guidance: 'Step into even front light so the brim does not cast shadows across cheekbones.',
    ratioNote: 'Forehead shaded — verify face-length blend after removing cap.',
  },
  braids: {
    label: 'Braids',
    guidance: 'Tuck front strands behind ears for an unobstructed cheekbone read.',
    ratioNote: 'Added volume at sides — stencil focuses on inner jaw-to-brow line.',
  },
  beard: {
    label: 'Beard',
    guidance: 'Look straight ahead with chin level so jaw angle reads evenly.',
    ratioNote: 'Full beard widens lower third — consider balancing height at the crown.',
  },
};

export const STENCIL_SHAPE_PATHS: Record<FaceShape, { d: string; subtitle: string }> = {
  Oval: {
    d: 'M150 66 C198 66, 224 114, 224 176 C224 238, 192 284, 150 284 C108 284, 76 238, 76 176 C76 114, 102 66, 150 66 Z',
    subtitle: 'Balanced length & gentle jaw taper',
  },
  Round: {
    d: 'M150 78 C202 78, 232 122, 232 178 C232 234, 200 272, 150 272 C100 272, 68 234, 68 178 C68 122, 98 78, 150 78 Z',
    subtitle: 'Soft angles with equal width & length',
  },
  Square: {
    d: 'M150 74 C194 74, 222 92, 224 136 L224 226 C224 260, 196 276, 150 276 C104 276, 76 260, 76 226 L76 136 C78 92, 106 74, 150 74 Z',
    subtitle: 'Strong forehead & defined jaw corners',
  },
  Diamond: {
    d: 'M150 64 C180 64, 200 100, 228 172 C202 236, 178 284, 150 284 C122 284, 98 236, 72 172 C100 100, 120 64, 150 64 Z',
    subtitle: 'Widest at cheekbones, tapered chin & brow',
  },
  Heart: {
    d: 'M150 70 C206 70, 232 104, 224 156 C214 214, 180 284, 150 284 C120 284, 86 214, 76 156 C68 104, 94 70, 150 70 Z',
    subtitle: 'Fuller brow narrowing to a pointed chin',
  },
  Oblong: {
    d: 'M150 52 C190 52, 212 96, 212 174 C212 248, 188 294, 150 294 C112 294, 88 248, 88 174 C88 96, 110 52, 150 52 Z',
    subtitle: 'Longer vertical line with even sides',
  },
};

const COMPLEMENTARY_SECONDARY_SHAPE: Record<FaceShape, FaceShape> = {
  Oval: 'Oblong',
  Oblong: 'Oval',
  Round: 'Oval',
  Square: 'Oblong',
  Diamond: 'Oval',
  Heart: 'Diamond',
};

/**
 * Zero-quota deterministic lighting/framing evaluator from sampled pixel luminance stats.
 */
export function evaluateLightingAndFramingStats(stats: {
  meanLuma: number; // 0..255
  centerLuma: number; // 0..255
  edgeLuma: number; // 0..255
  stdDevLuma: number; // 0..128
  width: number;
  height: number;
}): LightingFramingReport {
  const brightnessScore = Math.max(0, Math.min(1, stats.meanLuma / 200));
  const contrastScore = Math.max(0, Math.min(1, stats.stdDevLuma / 64));
  const backlitDelta = stats.edgeLuma - stats.centerLuma;

  let status: LightingFramingReport['status'] = 'good';
  let headline = 'Lighting & framing ready';
  let tip = 'Centered portrait in even light gives the sharpest proportion read.';
  let framingScore = 0.92;
  let needsRetakeHint = false;

  if (stats.centerLuma < 58 || stats.meanLuma < 55) {
    status = 'dim';
    headline = 'Light looks dim';
    tip = 'Step toward a window or overhead light so your jawline shadow clears.';
    framingScore = 0.56;
    needsRetakeHint = true;
  } else if (backlitDelta > 48 && stats.centerLuma < 115) {
    status = 'backlit';
    headline = 'Light is behind you';
    tip = 'Turn to face the light source so your cheekbones are evenly lit.';
    framingScore = 0.6;
    needsRetakeHint = true;
  } else if (stats.width > 0 && stats.height > 0 && stats.width / stats.height > 1.75) {
    status = 'off_center';
    headline = 'Wide crop detected';
    tip = 'Frame your head vertically inside the stencil for a tighter fit score.';
    framingScore = 0.66;
    needsRetakeHint = true;
  } else if (stats.stdDevLuma < 18) {
    status = 'dim';
    headline = 'Low contrast photo';
    tip = 'Use a clearer front-facing shot with sharper background separation.';
    framingScore = 0.62;
    needsRetakeHint = true;
  }

  return {
    status,
    brightnessScore: Math.round(brightnessScore * 100) / 100,
    contrastScore: Math.round(contrastScore * 100) / 100,
    framingScore,
    headline,
    tip,
    needsRetakeHint,
  };
}

/**
 * On-device zero-quota canvas pass to check lighting and centering before calling /api/scan.
 * Safely falls back to null when running headless or if canvas context is unavailable.
 */
export function analyzePortraitCanvasLighting(
  dataUrl: string
): Promise<LightingFramingReport | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const sampleSize = 64;
        const canvas = document.createElement('canvas');
        canvas.width = sampleSize;
        canvas.height = sampleSize;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
        const pixels = ctx.getImageData(0, 0, sampleSize, sampleSize).data;

        let sum = 0;
        let sumSq = 0;
        let centerSum = 0;
        let centerCount = 0;
        let edgeSum = 0;
        let edgeCount = 0;
        const total = sampleSize * sampleSize;

        for (let y = 0; y < sampleSize; y++) {
          for (let x = 0; x < sampleSize; x++) {
            const idx = (y * sampleSize + x) * 4;
            const luma =
              0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
            sum += luma;
            sumSq += luma * luma;
            const inCenter = x >= 16 && x < 48 && y >= 14 && y < 50;
            if (inCenter) {
              centerSum += luma;
              centerCount++;
            } else {
              edgeSum += luma;
              edgeCount++;
            }
          }
        }

        const meanLuma = sum / total;
        const variance = Math.max(0, sumSq / total - meanLuma * meanLuma);
        const stdDevLuma = Math.sqrt(variance);
        const centerLuma = centerCount > 0 ? centerSum / centerCount : meanLuma;
        const edgeLuma = edgeCount > 0 ? edgeSum / edgeCount : meanLuma;

        resolve(
          evaluateLightingAndFramingStats({
            meanLuma,
            centerLuma,
            edgeLuma,
            stdDevLuma,
            width: img.naturalWidth || img.width,
            height: img.naturalHeight || img.height,
          })
        );
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/**
 * Computes normalized 2-shape blended leans summing to exactly 100% (e.g., 74% Oval / 26% Oblong).
 */
export function computeBlendedShapeLeans(
  primaryShape: FaceShape,
  confidencePct: number,
  ratios?: FacialRatioInput
): BlendedShapeLean[] {
  const clampedConf = Math.max(52, Math.min(96, Math.round(confidencePct || 74)));
  let secondary: FaceShape = COMPLEMENTARY_SECONDARY_SHAPE[primaryShape];

  if (ratios?.foreheadWidth && ratios?.cheekboneWidth && ratios?.jawWidth && ratios?.faceLength) {
    const lengthToCheek = ratios.faceLength / Math.max(1, ratios.cheekboneWidth);
    const jawToCheek = ratios.jawWidth / Math.max(1, ratios.cheekboneWidth);
    const foreheadToJaw = ratios.foreheadWidth / Math.max(1, ratios.jawWidth);

    if (primaryShape === 'Oval' && lengthToCheek >= 1.38) secondary = 'Oblong';
    else if (primaryShape === 'Oval' && jawToCheek >= 0.88) secondary = 'Square';
    else if (primaryShape === 'Oval' && foreheadToJaw >= 1.15) secondary = 'Heart';
    else if (primaryShape === 'Square' && lengthToCheek < 1.24) secondary = 'Round';
    else if (primaryShape === 'Round' && jawToCheek >= 0.9) secondary = 'Square';
    else if (primaryShape === 'Diamond' && foreheadToJaw >= 1.18) secondary = 'Heart';
  }

  // Keep primary lean in a realistic blended band (58%..88%) so results communicate natural variation
  const primaryPct = Math.max(58, Math.min(88, Math.round(clampedConf * 0.84)));
  const secondaryPct = 100 - primaryPct;

  return [
    { shape: primaryShape, pct: primaryPct },
    { shape: secondary, pct: secondaryPct },
  ];
}

export function formatBlendedShapeLeansLabel(leans: BlendedShapeLean[]): string {
  return leans.map((item) => `${item.pct}% ${item.shape}`).join(' / ');
}
