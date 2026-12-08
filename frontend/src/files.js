import { ApiError, api } from './api.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const IMAGE_ACCEPT =
  '.png,.jpg,.jpeg,.webp,.gif,.bmp,image/png,image/jpeg,image/webp,image/gif,image/bmp';

const IMAGE_EXTENSIONS = /\.(png|jpe?g|webp|gif|bmp)$/i;
const IMAGE_MIMES = new Set([
  '',
  'application/octet-stream',
  'image/png',
  'image/x-png',
  'image/apng',
  'image/jpeg',
  'image/pjpeg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/x-ms-bmp',
]);

const unsupportedImageError = () =>
  new ApiError(415, {
    error: {
      code: 'UNSUPPORTED_IMAGE_TYPE',
      message: 'Поддерживаются только изображения: PNG, JPEG, GIF, BMP и WebP',
    },
  });

export async function uploadFile(file) {
  if (file && file.size > MAX_FILE_BYTES) {
    throw new ApiError(413, {
      error: { code: 'FILE_TOO_LARGE', message: 'Максимальный размер файла 10 МБ' },
    });
  }

  const body = new FormData();

  body.append('file', file);

  return (await api('/files', { method: 'POST', body })).file;
}

export function deleteUnusedFile(id) {
  if (!id) {
    return Promise.resolve();
  }

  return api(`/files/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
}

export async function uploadImage(file) {
  if (file && file.size > MAX_FILE_BYTES) {
    throw new ApiError(413, {
      error: { code: 'FILE_TOO_LARGE', message: 'Максимальный размер файла 10 МБ' },
    });
  }

  if (
    !file ||
    !IMAGE_EXTENSIONS.test(file.name ?? '') ||
    !IMAGE_MIMES.has((file.type ?? '').toLowerCase())
  ) {
    throw unsupportedImageError();
  }

  try {
    return await uploadFile(file);
  } catch (error) {
    if (error?.status === 415 || error?.code === 'UNSUPPORTED_FILE_TYPE') {
      throw unsupportedImageError();
    }

    throw error;
  }
}
