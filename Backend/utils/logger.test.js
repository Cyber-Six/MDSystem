jest.mock('dotenv', () => ({ config: jest.fn() }));
const fs = require('node:fs');
const { withEnvironment } = require('../test-support/fixtures.cjs');

test('sanitizes both transports, drops raw splat data and bounds disk use', () => {
  const restore = withEnvironment({ LOG_FILE_ENABLED: 'true', LOGGER_DIR: fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'mds-log-')),
    LOG_FILE_MB: '2', LOG_FILE_COUNT: '0', LOG_FORMAT: 'json' });

  try {
    const logger = require('./logger');
    const file = logger.transports.find(t => t.filename);
    expect(file).toMatchObject({ maxsize: 2097152, maxFiles: 5 });
    const info = logger.format.transform({ level: 'info', message: 'hi synthetic@example.test Bearer sensitive',
      nested: { otp: 'sensitive', password: 'sensitive', token: 'sensitive' }, [Symbol.for('splat')]: ['sensitive'] });
    expect(JSON.stringify(info)).not.toMatch(/sensitive|example.test/);
    expect(info[Symbol.for('splat')]).toBeUndefined();
    logger.close();
  } finally { restore(); }
});

test('continues with console when directory creation is denied', () => {
  jest.resetModules();
  const restore = withEnvironment({ LOG_FILE_ENABLED: 'true' });
  const mkdir = jest.spyOn(fs, 'mkdirSync').mockImplementation(() => { throw Error('denied'); });
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const logger = require('./logger');
    expect(warn).toHaveBeenCalled();
    expect(logger.transports).toHaveLength(1);
    logger.close();
  } finally { mkdir.mockRestore(); warn.mockRestore(); restore(); }
});
