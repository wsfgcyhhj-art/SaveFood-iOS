const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function readEnvNumber(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

const metaEnv = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;

export const PHOTO_COMPRESSION_CONFIG = {
  maxSide: readEnvNumber(metaEnv?.VITE_PHOTO_MAX_SIDE, 1024),
  fallbackMaxSide: 800,
  targetMaxBytes: readEnvNumber(metaEnv?.VITE_PHOTO_TARGET_BYTES, 240 * 1024),
  initialQuality: 0.82,
  minQuality: 0.68,
  qualityStep: 0.04,
} as const;

export function validateImageFile(file: File | null | undefined): File {
  if (!file || !ALLOWED_IMAGE_TYPES.has(file.type) || file.size > MAX_FILE_BYTES) {
    throw new Error('Нужен JPG, PNG или WebP до 10 МБ.');
  }
  return file;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  const kb = Math.round(bytes / 1024);
  if (kb < 1024) return `${kb} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeWithHtmlImage(file: File): Promise<DecodedImage> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      } catch {
        // Fallback to HTMLImageElement for older WebView / Safari builds.
      }
    }
  }
  return decodeWithHtmlImage(file);
}

function renderJpegBlob(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxSide: number,
  quality: number,
): Promise<Blob | null> {
  const scale = Math.min(1, maxSide / Math.max(srcWidth, srcHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(srcWidth * scale));
  canvas.height = Math.max(1, Math.round(srcHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return Promise.reject(new Error('Не удалось инициализировать canvas для сжатия фото.'));
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

  return new Promise<Blob | null>(resolve => {
    canvas.toBlob(
      blob => {
        canvas.width = 0;
        canvas.height = 0;
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

export async function compressPhoto(file: File): Promise<File> {
  const decoded = await decodeImage(file);
  try {
    let bestBlob: Blob | null = null;
    let currentMaxSide: number = PHOTO_COMPRESSION_CONFIG.maxSide;

    for (let pass = 0; pass < 2; pass += 1) {
      let quality: number = PHOTO_COMPRESSION_CONFIG.initialQuality;
      while (quality >= PHOTO_COMPRESSION_CONFIG.minQuality - 1e-6) {
        const candidate = await renderJpegBlob(
          decoded.source,
          decoded.width,
          decoded.height,
          currentMaxSide,
          Number(quality.toFixed(2)),
        );
        if (candidate) {
          bestBlob = candidate;
          if (candidate.size <= PHOTO_COMPRESSION_CONFIG.targetMaxBytes) {
            return new File([candidate], 'savefood-photo.jpg', { type: 'image/jpeg' });
          }
        }
        quality -= PHOTO_COMPRESSION_CONFIG.qualityStep;
      }
      currentMaxSide = PHOTO_COMPRESSION_CONFIG.fallbackMaxSide;
    }

    if (!bestBlob) {
      throw new Error('Не удалось обработать фото.');
    }
    return new File([bestBlob], 'savefood-photo.jpg', { type: 'image/jpeg' });
  } finally {
    decoded.cleanup();
  }
}
