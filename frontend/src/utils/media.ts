const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_DIMENSION_PX = 1280;

export function validateImageFile(file: File | null | undefined): File {
  if (!file || !ALLOWED_IMAGE_TYPES.has(file.type) || file.size > MAX_FILE_BYTES) {
    throw new Error('Нужен JPG, PNG или WebP до 10 МБ.');
  }
  return file;
}

export async function compressPhoto(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Не удалось инициализировать canvas для сжатия фото.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
  if (!blob) {
    throw new Error('Не удалось обработать фото.');
  }
  return new File([blob], 'savefood-photo.jpg', { type: 'image/jpeg' });
}
