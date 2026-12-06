import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** @type {import('jest').Config} */
export default {
  displayName: 'patient',
  testEnvironment: 'jsdom',
  setupFilesAfterEnv: ['<rootDir>/../jest.setup.js'],
  transform: {
    '^.+\\.[jt]sx?$': 'babel-jest',
  },
  testMatch: ['**/__tests__/**/*.test.js', '**/*.test.js'],
  testPathIgnorePatterns: ['/node_modules/'],
  moduleNameMapper: {
    '^react$': require.resolve('react'),
    '^node:test$': '<rootDir>/__mocks__/node-test.cjs',
    '^node:assert/strict$': '<rootDir>/__mocks__/node-assert-strict.cjs',
  },
  collectCoverageFrom: [
    'src/**/*.{js,jsx,ts,tsx}',
    '!src/**/*.d.ts',
    '!src/**/*.config.*',
    '!src/**/__tests__/**',
    '!src/**/__mocks__/**',
  ],
};
