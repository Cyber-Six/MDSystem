'use strict';

jest.mock('node:fs', () => ({
  existsSync: jest.fn(),
  readFileSync: jest.fn(),
  writeFileSync: jest.fn(),
}));
jest.mock('node:crypto', () => ({ randomBytes: jest.fn() }));

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const envPath = path.resolve(__dirname, '../../.env');
const generatedKey = 'ab'.repeat(32);
const assignment = `TOTP_ENCRYPTION_KEY=${generatedKey}`;

function runSetup() {
  jest.isolateModules(() => require('./setup-totp-key'));
}

beforeEach(() => {
  jest.resetAllMocks();
  fs.existsSync.mockReturnValue(true);
  randomBytes.mockReturnValue(Buffer.alloc(32, 0xab));
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

test('creates the root .env with a 32-byte hex key when the file is missing', () => {
  fs.existsSync.mockReturnValue(false);

  runSetup();

  expect(fs.existsSync).toHaveBeenCalledWith(envPath);
  expect(fs.readFileSync).not.toHaveBeenCalled();
  expect(randomBytes).toHaveBeenCalledWith(32);
  expect(fs.writeFileSync).toHaveBeenCalledWith(envPath, assignment + '\n', { mode: 0o600 });
  expect(console.log).toHaveBeenCalledWith('TOTP_ENCRYPTION_KEY written to the root .env.');
});

test('preserves a configured key without generating a new one or writing the file', () => {
  fs.readFileSync.mockReturnValue(`TOTP_ENCRYPTION_KEY="${'cd'.repeat(32)}"\n`);

  runSetup();

  expect(fs.readFileSync).toHaveBeenCalledWith(envPath, 'utf8');
  expect(randomBytes).not.toHaveBeenCalled();
  expect(fs.writeFileSync).not.toHaveBeenCalled();
  expect(console.log).toHaveBeenCalledWith('TOTP_ENCRYPTION_KEY already set in the root .env.');
});

test.each(['OTHER=value', 'OTHER=value\n'])('appends a key to existing contents %j', contents => {
  fs.readFileSync.mockReturnValue(contents);

  runSetup();

  expect(fs.writeFileSync).toHaveBeenCalledWith(envPath, `OTHER=value\n${assignment}\n`, { mode: 0o600 });
});

test.each(['', '""', "''"])('fills an empty key %j in place and preserves the comment and CRLF', empty => {
  fs.readFileSync.mockReturnValue(`  export TOTP_ENCRYPTION_KEY = ${empty} # setup\r\nOTHER=value\r\n`);

  runSetup();

  expect(fs.writeFileSync).toHaveBeenCalledWith(envPath, `  export ${assignment} # setup\r\nOTHER=value\r\n`, {
    mode: 0o600,
  });
});
