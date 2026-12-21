import { computeResizedDimensions } from './groomLogic';

export interface CompressedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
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
      throw new Error('Browser canvas is unavailable for image compression.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] || '';
    return {
      dataUrl,
      base64,
      mimeType: 'image/jpeg',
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
  // Mirror selfie horizontally so captured image matches user preview naturally
  ctx.translate(width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1] || '';
  return {
    dataUrl,
    base64,
    mimeType: 'image/jpeg',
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
