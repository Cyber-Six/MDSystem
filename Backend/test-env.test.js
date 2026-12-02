test('supplies non-secret placeholders for runtime configuration validation', () => {
  expect(process.env.POSTGRES_HOST).toBeTruthy();
  expect(process.env.JWT_SECRET).toBeTruthy();
  expect(process.env.REDIS_PASSWORD).toBeTruthy();
  expect(process.env.SMTP_USER).toBeTruthy();
  expect(process.env.TOTP_ENCRYPTION_KEY).toHaveLength(64);
  expect(process.env.MEDIA_PATH).toBeTruthy();
});
