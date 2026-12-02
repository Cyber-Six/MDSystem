// Safe placeholders let unit tests import modules that validate runtime config.
// Integration tests must provide their own disposable service configuration.
process.env.POSTGRES_HOST ||= '127.0.0.1';
process.env.POSTGRES_USER ||= 'mdsystem_test';
process.env.POSTGRES_PASSWORD ||= 'mdsystem_test';
process.env.POSTGRES_DB ||= 'mdsystem_test';
process.env.JWT_SECRET ||= 'test-only-jwt-secret';
process.env.REDIS_PASSWORD ||= 'mdsystem_test';
process.env.SMTP_USER ||= 'test@example.invalid';
process.env.SMTP_PASS ||= 'mdsystem_test';
process.env.TOTP_ENCRYPTION_KEY ||= '0'.repeat(64);
process.env.MEDIA_PATH ||= require('path').join(require('os').tmpdir(), 'mdsystem-jest-media');
process.env.MEDIA_SIZE_MB ||= '50';
