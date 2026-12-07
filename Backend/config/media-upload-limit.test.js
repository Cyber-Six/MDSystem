jest.mock('dotenv', () => ({ config: jest.fn() }));

const { withEnvironment } = require('../test-support/fixtures.cjs');
let restore;

afterEach(() => {
  restore();
  jest.resetModules();
  jest.clearAllMocks();
});

test('uses the configured size in MiB', () => {
  restore = withEnvironment({ MEDIA_FILE: '7' });
  expect(require('./media-upload-limit')).toEqual({ fileSizeMB: 7, maxFileSize: 7 * 1024 * 1024 });
  expect(require('dotenv').config).not.toHaveBeenCalled();
});

test('reads the root environment file and falls back to 5 MiB', () => {
  restore = withEnvironment({ MEDIA_FILE: undefined });
  expect(require('./media-upload-limit').fileSizeMB).toBe(5);
  expect(require('dotenv').config).toHaveBeenCalled();
});

test.each(['0', '-1', '1.5', 'invalid', '9007199254740991'])('rejects invalid size %s', value => {
  restore = withEnvironment({ MEDIA_FILE: value });
  expect(() => require('./media-upload-limit')).toThrow('MEDIA_FILE must be a positive whole number in MiB');
});
