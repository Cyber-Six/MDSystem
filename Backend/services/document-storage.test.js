const path = require('node:path');

jest.mock('node:fs/promises', () => ({
  readdir: jest.fn(), stat: jest.fn(), mkdir: jest.fn(), rename: jest.fn(),
}));
jest.mock('../config/db.js', () => ({ query: jest.fn(), connect: jest.fn() }));
jest.mock('../config/multer.js', () => ({
  MEDIA_PATH: { documents: require('node:path').resolve('media/committed/documents') },
  isMediaId: value => /^[a-f0-9-]{36}$/.test(value),
  deleteFile: jest.fn(),
}));
jest.mock('../utils/logger.js', () => ({ warn: jest.fn() }));

const fs = require('node:fs/promises');
const db = require('../config/db.js');
const { MEDIA_PATH, deleteFile } = require('../config/multer.js');
const logger = require('../utils/logger.js');
const { reconcileDocumentFiles, deleteUnreferencedDocumentFile } = require('./document-storage.js');

const id = '00000000-0000-4000-8000-000000000001';
const filename = `${id}.pdf`;
const fileEntry = { name: filename, isFile: () => true };

beforeEach(() => {
  jest.resetAllMocks();
  fs.readdir.mockResolvedValue([fileEntry]);
  fs.stat.mockResolvedValue({ mtimeMs: 0, ctimeMs: 0 });
  db.query.mockResolvedValue({ rows: [] });
});

test.each([true, false])('rechecks the reference under the upload lock (linked: %s)', async linked => {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation(sql => ({ rows: sql.startsWith('SELECT 1') && linked ? [{}] : [] }));
  db.connect.mockResolvedValue(client);

  await reconcileDocumentFiles();

  expect(client.query).toHaveBeenNthCalledWith(2, expect.stringContaining('pg_advisory_xact_lock'), [expect.any(Number), id]);
  expect(client.query).toHaveBeenNthCalledWith(3, expect.stringContaining('"patientRawDocument"'), [id]);
  expect(client.release).toHaveBeenCalled();
  if (linked) {
    expect(fs.rename).not.toHaveBeenCalled();
  } else {
    expect(fs.rename).toHaveBeenCalledWith(path.join(MEDIA_PATH.documents, filename), expect.stringContaining('document-quarantine'));
  }
});

test('keeps recent untracked files in place', async () => {
  fs.stat.mockResolvedValue({ mtimeMs: 0, ctimeMs: Date.now() });
  await reconcileDocumentFiles();
  expect(db.connect).not.toHaveBeenCalled();
  expect(fs.rename).not.toHaveBeenCalled();
});

test('reports a missing attachment without changing the database', async () => {
  fs.readdir.mockResolvedValue([]);
  db.query.mockResolvedValue({ rows: [{ file: id }] });
  await reconcileDocumentFiles();
  expect(logger.warn).toHaveBeenCalledWith(expect.any(String), { quarantined: 0, missing: 1 });
  expect(db.connect).not.toHaveBeenCalled();
});

test('preserves an attachment shared with another record', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [{}] }) };
  await deleteUnreferencedDocumentFile(client, id);
  expect(deleteFile).not.toHaveBeenCalled();
});
