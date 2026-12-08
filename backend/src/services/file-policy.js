import { extname } from 'node:path';
import { createHash } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { AppError } from '../utils/app-error.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const fileTypes = Object.freeze({
  '.gif': ['image/gif'],
  '.bmp': ['image/bmp', 'image/x-ms-bmp'],
  '.png': ['image/png', 'image/x-png', 'image/apng'],
  '.jpg': ['image/jpeg', 'image/pjpeg'],
  '.jpeg': ['image/jpeg', 'image/pjpeg'],
  '.webp': ['image/webp'],
  '.pdf': ['application/pdf'],
  '.txt': ['text/plain'],
  '.zip': ['application/zip', 'application/x-zip-compressed'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.mp4': ['video/mp4'],
});

const IMAGE_EXTENSIONS = new Set(['.gif', '.bmp', '.png', '.jpg', '.jpeg', '.webp']);
const IMAGE_UPLOAD_MIMES = new Set([
  '',
  'application/octet-stream',
  'image/gif',
  'image/bmp',
  'image/x-ms-bmp',
  'image/png',
  'image/x-png',
  'image/apng',
  'image/jpeg',
  'image/pjpeg',
  'image/webp',
]);
const DETECTED_IMAGE_MAP = Object.freeze({
  'image/gif': { mimeType: 'image/gif', extension: '.gif' },
  'image/bmp': { mimeType: 'image/bmp', extension: '.bmp' },
  'image/x-ms-bmp': { mimeType: 'image/bmp', extension: '.bmp' },
  'image/png': { mimeType: 'image/png', extension: '.png' },
  'image/apng': { mimeType: 'image/png', extension: '.png' },
  'image/jpeg': { mimeType: 'image/jpeg', extension: '.jpg' },
  'image/webp': { mimeType: 'image/webp', extension: '.webp' },
});

const unsupported = () =>
  new AppError(
    415,
    'UNSUPPORTED_FILE_TYPE',
    'Поддерживаются PNG, JPEG, GIF, BMP, WebP, PDF, TXT, DOCX, ZIP и MP4',
  );

// проверка имени файла и соответствия заявленного типа его расширению
export function validateFileHeader(file) {
  const name = file.originalname;

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 255 ||
    /[/\\\u0000-\u001f\u007f]/.test(name) ||
    name.trim() === '.' ||
    name.trim() === '..'
  ) {
    throw new AppError(422, 'INVALID_FILE_NAME', 'Недопустимое имя файла');
  }

  const extension = extname(name).toLowerCase();
  const declaredMime = String(file.mimetype ?? '').toLowerCase();

  if (IMAGE_EXTENSIONS.has(extension)) {
    if (!IMAGE_UPLOAD_MIMES.has(declaredMime)) {
      throw unsupported();
    }

    return;
  }

  if (!fileTypes[extension]?.includes(declaredMime)) {
    throw unsupported();
  }
}

// проверка размера и содержимого файла с определением формата и вычислением хеша
export async function inspectFile(file) {
  if (!file?.buffer?.length) {
    throw new AppError(422, 'EMPTY_FILE', 'Выберите непустой файл');
  }

  if (file.buffer.length > MAX_FILE_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Максимальный размер файла 10 МБ');
  }

  validateFileHeader(file);

  const extension = extname(file.originalname).toLowerCase();
  let detected;

  try {
    detected = await fileTypeFromBuffer(file.buffer);
  } catch {
    throw unsupported();
  }

  if (extension === '.txt') {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer);

      if (detected || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
        throw unsupported();
      }
    } catch {
      throw unsupported();
    }
  } else if (IMAGE_EXTENSIONS.has(extension)) {
    const normalized = detected ? DETECTED_IMAGE_MAP[detected.mime] : null;

    if (!normalized) {
      throw unsupported();
    }

    return {
      originalName: file.originalname,
      mimeType: normalized.mimeType,
      sizeBytes: file.buffer.length,
      extension: normalized.extension,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
    };
  } else if (!detected || !fileTypes[extension].includes(detected.mime)) {
    throw unsupported();
  }

  return {
    originalName: file.originalname,
    mimeType: detected?.mime ?? 'text/plain',
    sizeBytes: file.buffer.length,
    extension: extension === '.jpeg' ? '.jpg' : extension,
    sha256: createHash('sha256').update(file.buffer).digest('hex'),
  };
}
