import { computeResizedDimensions } from './groomLogic';
import { hasJpegExifSegment } from './formatters';

export interface CompressedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  exifStripped: boolean;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function canvasToCleanJpeg(
  canvas: HTMLCanvasElement,
  quality: number
): Omit<CompressedImageResult, 'width' | 'height'> {
  // Re-encoding through an HTMLCanvasElement strips EXIF/GPS/camera metadata segments cleanly.
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1] || '';
  let exifStripped = true;
  try {
    exifStripped = !hasJpegExifSegment(base64ToBytes(base64));
  } catch {
    exifStripped = true;
  }
  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
    exifStripped,
  };
}

export async function compressFileToJpeg(
  file: File,
  maxWidth = 1024,
  quality = 0.85
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });

    const { width, height } = computeResizedDimensions(
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      maxWidth
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas is unavailable for image processing.');
    }
    // Paint clean white backing before draw so transparent PNG/WebP convert predictably
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const encoded = canvasToCleanJpeg(canvas, quality);
    return {
      ...encoded,
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function captureVideoFrameToJpeg(
  video: HTMLVideoElement,
  maxWidth = 1024,
  quality = 0.86
): CompressedImageResult {
  const srcWidth = video.videoWidth || 640;
  const srcHeight = video.videoHeight || 480;
  const { width, height } = computeResizedDimensions(srcWidth, srcHeight, maxWidth);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas is unavailable for camera capture.');
  }
  ctx.translate(width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, width, height);

  const encoded = canvasToCleanJpeg(canvas, quality);
  return {
    ...encoded,
    width,
    height,
  };
}

export async function fetchUrlToCompressedJpeg(
  imageUrl: string,
  maxWidth = 1024,
  quality = 0.85
): Promise<CompressedImageResult> {
  const response = await fetch(imageUrl);
  if (!response.ok) {
    throw new Error('Could not load preset style image.');
  }
  const blob = await response.blob();
  const file = new File([blob], 'preset.jpg', { type: blob.type || 'image/jpeg' });
  return compressFileToJpeg(file, maxWidth, quality);
}
