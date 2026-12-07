const path = require('node:path');
const dotenv = require('dotenv');

const templateEnvironment = {};
if (process.env.MEDIA_FILE === undefined) {
  dotenv.config({ path: path.resolve(__dirname, '../../.env'), processEnv: templateEnvironment, quiet: true });
}
const fileSizeMB = Number(process.env.MEDIA_FILE ?? templateEnvironment.MEDIA_FILE ?? 5);
const maxFileSize = fileSizeMB * 1024 * 1024;

if (!Number.isSafeInteger(fileSizeMB) || fileSizeMB <= 0 || !Number.isSafeInteger(maxFileSize + 1)) {
  throw new Error('MEDIA_FILE must be a positive whole number in MiB');
}

module.exports = { fileSizeMB, maxFileSize };
