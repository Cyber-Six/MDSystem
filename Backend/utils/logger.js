const winston = require("winston");
const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const { currentContext } = require('./log-context');
const sensitive = /password|secret|token|cookie|authorization|otp|email|session|credential|recipient|html|^(key|body|data|to|subject|stack|headers|query|variables|payload|attachment|params|phone|address|name)$/i;

function clean(value, depth = 0) {
  if (typeof value === 'string') return value
    .replace(/\bBearer\s+\S+/gi, '[redacted]')
    .replace(/[^\s@]+@[^\s@]+/g, '[redacted]')
    .replace(/([?&][^=\s]+)=([^&\s]+)/g, '$1=[redacted]')
    .replace(/[\r\n]/g, ' ');
  if (!value || typeof value !== 'object') return value;
  if (depth >= 5 || value instanceof Error || Buffer.isBuffer(value)) return '[redacted]';
  if (Array.isArray(value)) return value.map(item => clean(item, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, item]) =>
    [key, sensitive.test(key) ? '[redacted]' : clean(item, depth + 1)]));
}

// Rebuild the record so raw Winston splat arguments cannot reach either transport.
const sanitize = { transform(info) {
  const safe = { ...clean(info), ...currentContext() };
  safe[Symbol.for('level')] = info[Symbol.for('level')];
  return safe;
} };

function limit(name, fallback, maximum) {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 && value <= maximum ? value : fallback;
}

function files() {
  if (process.env.LOG_FILE_ENABLED === 'false' ||
      (process.env.NODE_ENV === 'test' && process.env.LOG_FILE_ENABLED !== 'true')) return [];
  try {
    const dir = process.env.LOGGER_DIR || 'logs';
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.accessSync(dir, fs.constants.W_OK);
    return [new winston.transports.File({
      filename: path.join(dir, 'app.log'),
      maxsize: limit('LOG_FILE_MB', 10, 1024) * 1024 * 1024,
      maxFiles: limit('LOG_FILE_COUNT', 5, 100),
      options: { flags: 'a', mode: 0o600 },
      format: winston.format.json(),
    })];
  } catch {
    console.warn('Log directory unavailable. Continuing with console output only.');
    return [];
  }
}

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",

  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: false }),
    sanitize
  ),

  transports: [
    new winston.transports.Console({
      format: process.env.LOG_FORMAT === 'text' ? winston.format.combine(
        winston.format.colorize(),
        winston.format.printf(({ timestamp, level, message, ...meta }) => {
          const base = `${timestamp} ${level}: ${message}`;
          return Object.keys(meta).length
            ? `${base} ${JSON.stringify(meta)}`
            : base;
        })
      ) : winston.format.json()
    }),

    ...files()
  ]
});
logger.on('error', () => console.warn('Log transport failed. Check logging configuration and storage.'));

// ✅ Export in multiple ways
module.exports = logger;        // default
module.exports.logger = logger; // named
module.exports.info = logger.info.bind(logger);
module.exports.error = logger.error.bind(logger);
module.exports.warn = logger.warn.bind(logger);
module.exports.debug = logger.debug.bind(logger);
