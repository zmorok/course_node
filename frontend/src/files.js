import { ApiError, api } from './api.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export async function uploadFile(file) {
  if (file && file.size > MAX_FILE_BYTES) {
    throw new ApiError(413, {
      error: { code: 'FILE_TOO_LARGE', message: 'Максимальный размер файла — 10 МБ' },
    });
  }

  const body = new FormData();

  body.append('file', file);

  return (await api('/files', { method: 'POST', body })).file;
}
