import { MAX_AVATAR_PHOTO_LENGTH, sanitizeAvatarPhotoUrl } from './profileEngine';

export const AVATAR_TARGET_PX = 192;
export const MAX_AVATAR_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB input cap

export interface SquareCropRect {
  sx: number;
  sy: number;
  size: number;
}

/**
 * Pure geometry helper to center-crop any aspect ratio into a square.
 */
export function computeCenterSquareCrop(width: number, height: number): SquareCropRect {
  const safeW = Math.max(1, Math.floor(Number(width) || 1));
  const safeH = Math.max(1, Math.floor(Number(height) || 1));
  const size = Math.min(safeW, safeH);
  return {
    sx: Math.floor((safeW - size) / 2),
    sy: Math.floor((safeH - size) / 2),
    size,
  };
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Unsupported or corrupted image format.'));
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Center-crops and compresses an uploaded image file into a compact WebP/JPEG data URL
 * safe to store directly in Firestore user profiles and Study Room presence cards.
 */
export async function processAvatarFileToDataUrl(file: File): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file (PNG, JPG, or WebP).');
  }
  if (file.size > MAX_AVATAR_UPLOAD_BYTES) {
    throw new Error('Image is too large (max 10 MB).');
  }

  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('Image dimensions could not be read.');
  }

  const crop = computeCenterSquareCrop(srcW, srcH);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_TARGET_PX;
  canvas.height = AVATAR_TARGET_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    crop.sx,
    crop.sy,
    crop.size,
    crop.size,
    0,
    0,
    AVATAR_TARGET_PX,
    AVATAR_TARGET_PX
  );

  const attempts: Array<[string, number]> = [
    ['image/webp', 0.82],
    ['image/webp', 0.68],
    ['image/jpeg', 0.8],
    ['image/jpeg', 0.64],
    ['image/jpeg', 0.5],
  ];

  for (const [mime, quality] of attempts) {
    const candidate = canvas.toDataURL(mime, quality);
    const valid = sanitizeAvatarPhotoUrl(candidate);
    if (valid && valid.length <= MAX_AVATAR_PHOTO_LENGTH - 500) {
      return valid;
    }
  }

  throw new Error('Could not compress avatar image under Firestore limits.');
}
