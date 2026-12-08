import { createHash } from 'node:crypto';
import { AppError } from '../utils/app-error.js';
import { auditData } from '../utils/audit-data.js';
import { MIN_DATE_YEAR, MAX_DATE_YEAR } from '../validators/projects.js';

function stable(value) {
  if (Array.isArray(value)) {
    return value.map(stable);
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stable(value[key])]),
    );
  }

  return value;
}

// разбор и проверка архива аудита с подготовкой данных и хешей для импорта
export function parseAuditArchive(buffer) {
  let payload;

  try {
    payload = JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new AppError(422, 'INVALID_AUDIT_ARCHIVE', 'Файл должен содержать корректный JSON');
  }

  const entries = Array.isArray(payload)
    ? payload
    : payload?.format === 'workify-audit' && payload.version === 1
      ? payload.entries
      : null;

  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 5000) {
    throw new AppError(
      422,
      'INVALID_AUDIT_ARCHIVE',
      'Нужен архив Workify или WPF из 1–5000 событий',
    );
  }

  return entries.map((row) => {
    const rawDate = row?.createdAt ?? row?.changed_at;
    const parsedTime = typeof rawDate === 'string' ? Date.parse(rawDate) : NaN;
    const validCalendarDate =
      typeof rawDate === 'string' &&
      (!/^\d{4}-\d{2}-\d{2}/.test(rawDate) ||
        (Number.isFinite(Date.parse(`${rawDate.slice(0, 10)}T00:00:00Z`)) &&
          new Date(`${rawDate.slice(0, 10)}T00:00:00Z`).toISOString().slice(0, 10) ===
            rawDate.slice(0, 10)));
    const parsedYear = Number.isFinite(parsedTime) ? new Date(parsedTime).getUTCFullYear() : NaN;

    if (
      !row ||
      typeof row !== 'object' ||
      Array.isArray(row) ||
      typeof row.action !== 'string' ||
      !row.action.trim() ||
      row.action.length > 100 ||
      /[\u0000-\u001f\u007f]/.test(row.action) ||
      !Number.isFinite(parsedTime) ||
      !validCalendarDate ||
      parsedYear < MIN_DATE_YEAR ||
      parsedYear > MAX_DATE_YEAR
    ) {
      throw new AppError(
        422,
        'INVALID_AUDIT_ARCHIVE',
        'У события должны быть действие и корректная дата',
      );
    }

    const data = stable(auditData(row));

    return { data, digest: createHash('sha256').update(JSON.stringify(data)).digest('hex') };
  });
}
