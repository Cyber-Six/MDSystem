const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

jest.mock('multer', () => Object.assign(jest.fn(() => 'upload-middleware'), { memoryStorage: jest.fn(() => 'memory-storage') }));
jest.mock('file-type', () => ({ fileTypeFromBuffer: jest.fn() }), { virtual: true });
jest.mock('uuid', () => ({ v4: jest.fn() }));
jest.mock('./redis', () => ({
  incrementMediaStagingCount: jest.fn(async () => true),
  decrementMediaStagingCount: jest.fn(async () => true),
}));
jest.mock('../utils/logger', () => require('../test-support/fixtures.cjs').loggerMock());

const { v4 } = require('uuid');
const redis = require('./redis');
const { withEnvironment } = require('../test-support/fixtures.cjs');

const stagedId = '01234567-89ab-4cde-8f01-23456789abcd';
const promotedId = '9a0b1c2d-3e4f-4567-89ab-cdef01234567';
let root;
let restoreEnvironment;
let media;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'mds-healthchat-media-'));
  restoreEnvironment = withEnvironment({ MEDIA_PATH: root, MEDIA_SIZE_MB: undefined });
  jest.resetModules();
  jest.doMock('./redis', () => redis);
  jest.doMock('../utils/logger', () => require('../test-support/fixtures.cjs').loggerMock());
  jest.doMock('uuid', () => ({ v4 }));
  media = require('./multer');
  v4.mockReset();
  v4.mockReturnValueOnce(stagedId).mockReturnValueOnce(promotedId);
});

afterEach(async () => {
  restoreEnvironment();
  const resolvedRoot = path.resolve(root);
  const tempParent = `${path.resolve(os.tmpdir())}${path.sep}`;
  if (!resolvedRoot.startsWith(tempParent)) throw new Error('Refusing to remove media test data outside the OS temp directory.');
  await fs.rm(resolvedRoot, { recursive: true, force: true });
});

test('copies staged chat bytes without consuming staging, then cleans each copy after commit', async () => {
  const bytes = Buffer.from('synthetic patient attachment');
  const sourceId = await media.stageFile(2468, bytes, '.pdf');

  expect(sourceId).toBe(stagedId);
  const stagedPath = await media.getStagedFile(2468, stagedId);
  expect(await fs.readFile(stagedPath)).toEqual(bytes);

  const copiedId = await media.copyStagedFile(2468, stagedId, 'eConsultation');
  expect(copiedId).toBe(promotedId);
  const promotedPath = path.join(media.MEDIA_PATH.eConsultation, `${promotedId}.pdf`);
  expect(await fs.readFile(promotedPath)).toEqual(bytes);
  expect(await fs.readFile(stagedPath)).toEqual(bytes);
  expect(redis.decrementMediaStagingCount).not.toHaveBeenCalled();

  await media.unstageFile(2468, stagedId);
  expect(await fs.access(stagedPath).then(() => true, () => false)).toBe(false);
  expect(await fs.readFile(promotedPath)).toEqual(bytes);

  await media.deleteFile('eConsultation', promotedId, true);
  expect(await fs.access(promotedPath).then(() => true, () => false)).toBe(false);
  expect(redis.decrementMediaStagingCount).toHaveBeenCalledTimes(1);
});
