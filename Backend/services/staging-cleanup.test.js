jest.mock('node:fs/promises', () => ({ readdir: jest.fn(), stat: jest.fn(), unlink: jest.fn() }));
jest.mock('../config/multer.js', () => ({ MEDIA_PATH: { staging: '/synthetic/staging' }, isMediaId: value => value === '00000000-0000-4000-8000-000000000001' }));
jest.mock('../utils/logger.js', () => ({ warn: jest.fn(), error: jest.fn() }));

const fs = require('node:fs/promises');
const path = require('node:path');
const { cleanupStagedFiles } = require('./staging-cleanup');

test('removes only old regular staged files under numeric user directories', async () => {
  const filename = '00000000-0000-4000-8000-000000000001.pdf';
  fs.readdir.mockResolvedValueOnce([
    { name: '42', isDirectory: () => true },
    { name: 'other', isDirectory: () => true },
    { name: '43', isDirectory: () => false },
  ]).mockResolvedValueOnce([
    { name: filename, isFile: () => true },
    { name: 'unknown.pdf', isFile: () => true },
    { name: filename, isFile: () => false },
  ]);
  fs.stat.mockResolvedValue({ mtimeMs: 0, ctimeMs: 0 });
  await cleanupStagedFiles(25 * 60 * 60 * 1000);
  expect(fs.unlink).toHaveBeenCalledTimes(1);
  expect(fs.unlink).toHaveBeenCalledWith(path.join('/synthetic/staging', '42', filename));
  fs.unlink.mockClear();
  fs.readdir.mockResolvedValueOnce([{ name: '42', isDirectory: () => true }]).mockResolvedValueOnce([{ name: filename, isFile: () => true }]);
  fs.stat.mockResolvedValue({ mtimeMs: 24 * 60 * 60 * 1000, ctimeMs: 0 });
  await cleanupStagedFiles(25 * 60 * 60 * 1000);
  expect(fs.unlink).not.toHaveBeenCalled();
});
