import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectFile, MAX_FILE_BYTES } from '../../src/services/file-policy.js';
import { createLocalStorage } from '../../src/storage/local-storage.js';
import { createFileService } from '../../src/services/file.service.js';
import { portfolioInput } from '../../src/validators/portfolio.js';

test('проверка файлов распознает форматы GIF и BMP по их фактическим сигнатурам', async () => {
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const bmp = Buffer.alloc(58);

  bmp.write('BM');
  bmp.writeUInt32LE(58, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(1, 18);
  bmp.writeInt32LE(1, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  bmp.writeUInt32LE(4, 34);
  assert.equal(
    (await inspectFile({ originalname: 'image.gif', mimetype: 'image/gif', buffer: gif })).mimeType,
    'image/gif',
  );
  assert.equal(
    (await inspectFile({ originalname: 'image.bmp', mimetype: 'image/bmp', buffer: bmp })).mimeType,
    'image/bmp',
  );
  await assert.rejects(
    inspectFile({
      originalname: 'image.gif',
      mimetype: 'image/gif',
      buffer: Buffer.from('not an image'),
    }),
  );

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  ]);

  assert.equal(
    (await inspectFile({ originalname: 'shot.png', mimetype: 'image/png', buffer: png })).mimeType,
    'image/png',
  );
  assert.equal(
    (await inspectFile({ originalname: 'shot.PNG', mimetype: 'image/x-png', buffer: png }))
      .mimeType,
    'image/png',
  );

  const reencoded = await inspectFile({
    originalname: 'saved-from-web.png',
    mimetype: 'image/png',
    buffer: jpeg,
  });

  assert.equal(reencoded.mimeType, 'image/jpeg');
  assert.equal(reencoded.extension, '.jpg');
});
test('проверка файлов отклоняет подмену MIME, исполняемые имена, path-traversal, пустые и слишком большие файлы', async () => {
  for (const input of [
    { originalname: 'x.png', mimetype: 'image/png', buffer: Buffer.from('<html>fake</html>') },
    { originalname: '../x.txt', mimetype: 'text/plain', buffer: Buffer.from('text') },
    { originalname: '..', mimetype: 'text/plain', buffer: Buffer.from('text') },
    { originalname: '.', mimetype: 'text/plain', buffer: Buffer.from('text') },
    { originalname: 'C:\\x.txt', mimetype: 'text/plain', buffer: Buffer.from('text') },
    { originalname: 'x.svg', mimetype: 'image/svg+xml', buffer: Buffer.from('<svg/>') },
    { originalname: 'x.txt', mimetype: 'text/plain', buffer: Buffer.from([0xff, 0, 0]) },
    { originalname: 'x.txt', mimetype: 'text/plain', buffer: Buffer.alloc(0) },
    { originalname: 'x.txt', mimetype: 'text/plain', buffer: Buffer.alloc(MAX_FILE_BYTES + 1) },
  ]) {
    await assert.rejects(inspectFile(input));
  }

  const result = await inspectFile({
    originalname: 'Описание...финал.txt',
    mimetype: 'text/plain',
    buffer: Buffer.from('Описание\nпроекта'),
  });

  assert.equal(result.mimeType, 'text/plain');
  assert.match(result.sha256, /^[a-f0-9]{64}$/);

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );

  assert.equal(
    (await inspectFile({ originalname: 'макет..v2.png', mimetype: 'image/png', buffer: png }))
      .mimeType,
    'image/png',
  );
});
test('локальное хранилище запрещает выход за пределы каталога и симлинки, не перезаписывает файлы и удаляет идемпотентно', async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'workify-storage-'));

  context.after(() => rm(root, { recursive: true, force: true }));

  const storage = createLocalStorage(root);

  await storage.save('file.txt', Buffer.from('original'));
  await assert.rejects(storage.save('file.txt', Buffer.from('changed')), { code: 'EEXIST' });
  for (const key of ['../outside', '/etc/passwd', 'C:\\file', 'x/y', 'x\\y', '..', 'x..y']) {
    await assert.rejects(storage.open(key));
  }
  await symlink(join(root, 'file.txt'), join(root, 'link.txt'));
  await assert.rejects(storage.open('link.txt'));
  assert.equal(await readFile(join(root, 'file.txt'), 'utf8'), 'original');
  await storage.remove('file.txt');
  await storage.remove('file.txt');
});
test('сбой транзакции метаданных удаляет уже сохраненный физический файл', async () => {
  const actor = { id: 'actor', role: 'CLIENT' };
  const removed = [];

  const service = createFileService({
    repository: {},

    storage: { save: async () => {}, remove: async (key) => removed.push(key) },
    transaction: async (operation) =>
      operation({
        lockActor: async () => actor,

        countOwn: async () => 0,

        insert: async () => {
          throw new Error('DB failed');
        },
      }),
  });

  await assert.rejects(
    service.upload(actor, {
      originalname: 'x.txt',
      mimetype: 'text/plain',
      buffer: Buffer.from('text'),
    }),
  );
  assert.equal(removed.length, 1);
  assert.match(removed[0], /^[a-f0-9-]{36}\.txt$/);
});
test('загрузка файла не ограничена прежней квотой в 50 файлов на пользователя', async () => {
  const actor = { id: 'actor', role: 'CLIENT' };
  let audited = false;

  const service = createFileService({
    repository: {},
    storage: { save: async () => {}, remove: async () => {} },
    transaction: async (operation) =>
      operation({
        lockActor: async () => actor,
        countOwn: async () => 50,
        insert: async (userId, file) => ({
          id: 'file-51',
          uploaded_by: userId,
          original_name: file.originalName,
          mime_type: file.mimeType,
          size_bytes: file.sizeBytes,
          sha256: file.sha256,
          created_at: new Date('2026-01-01T00:00:00Z'),
        }),
        audit: async () => {
          audited = true;
        },
      }),
  });

  const saved = await service.upload(actor, {
    originalname: 'extra.txt',
    mimetype: 'text/plain',
    buffer: Buffer.from('51-й файл'),
  });

  assert.equal(saved.id, 'file-51');
  assert.equal(saved.originalName, 'extra.txt');
  assert.equal(audited, true);
});
test('сбой физического удаления сохраняет маркер удаления и повторяет попытку без раскрытия деталей', async () => {
  let fail = true;
  let finished = 0;
  const logs = [];

  const service = createFileService({
    repository: {
      pendingDeletes: async () => [{ id: 'id', storage_key: 'safe.txt' }],

      finishDelete: async () => finished++,
    },
    storage: {
      remove: async () => {
        if (fail) {
          throw new Error('/private/path');
        }
      },
    },
    logger: { error: (value) => logs.push(value) },
  });

  await service.drainDeletes();
  assert.equal(finished, 0);
  assert(!logs.join('').includes('/private/path'));
  fail = false;
  await service.drainDeletes();
  assert.equal(finished, 1);
});
test('портфолио валидирует безопасные ссылки, лимиты текста, уникальные вложения и белый список полей', () => {
  const valid = {
    title: ' Работа ',
    description: 'Описание\nпроекта',
    links: ['https://example.org/demo'],
  };

  assert.equal(portfolioInput(valid).title, 'Работа');
  assert.deepEqual(portfolioInput(valid).fileIds, []);
  for (const patch of [
    { title: '' },
    { description: 'x'.repeat(5001) },
    { links: ['javascript:alert(1)'] },
    { links: ['https://user:password@example.org'] },
    { links: ['file:///etc/passwd'] },
    { fileIds: ['bad'] },
    { userId: 'other' },
    { storageKey: '../x' },
  ]) {
    assert.throws(() => portfolioInput({ ...valid, ...patch }));
  }
});
