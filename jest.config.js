// Standalone backend coverage settings belong at the root in a multi-project run.
const backendConfig = require('./Backend/jest.config.js');
function project(rootDir, { coverageThreshold, ...config }) {
  return { ...config, rootDir: require('path').join(__dirname, rootDir) };
}

const clientCoveragePatterns = [
  'src/**/*.{js,jsx,ts,tsx}',
  'App.tsx',
  'index.ts',
  '!src/scripts/**',
  '!**/__tests__/**',
  '!**/__mocks__/**',
  '!**/*.d.ts',
  '!**/*.{test,spec}.{js,jsx,ts,tsx}',
  '!**/*.config.*',
];

function coverageFrom(project, patterns) {
  return patterns.map(pattern => pattern.startsWith('!')
    ? `!${project}/${pattern.slice(1)}`
    : `${project}/${pattern}`);
}

/** @type {import('jest').Config} */
module.exports = {
  projects: [
    project('Backend', backendConfig),
    project('packages/core', require('./packages/core/jest.config.cjs')),
    '<rootDir>/mds-mobile/jest.config.js',
    '<rootDir>/mds-patient/jest.config.js',
    '<rootDir>/mds-staff/jest.config.js',
    '<rootDir>/tests/jest.config.js',
  ],
  // Keep the normal test command fast; `npm run test:coverage` enables this
  // collection and enforces the thresholds below.
  collectCoverage: false,
  // Jest matches coverage patterns from the root config's directory.
  collectCoverageFrom: [
    ...coverageFrom('Backend', backendConfig.collectCoverageFrom),
    ...['packages/core', 'mds-mobile', 'mds-patient', 'mds-staff']
      .flatMap(project => coverageFrom(project, clientCoveragePatterns)),
  ],
  coverageDirectory: '<rootDir>/coverage',
  coverageReporters: ['text', 'lcov'],
  coverageThreshold: {
    global: backendConfig.coverageThreshold.global,
    './Backend/routes/auth/': {
      branches: 90, functions: 90, lines: 90, statements: 90,
    },
    './packages/core/src/internal/api-url.js': {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    './packages/core/src/services/': {
      functions: 95, lines: 95, statements: 95,
    },
    './packages/core/src/services/console-request-logger.js': {
      branches: 100,
    },
    './packages/core/src/services/google-oauth-service.js': {
      branches: 90,
    },
    './packages/core/src/services/recaptcha-service.js': {
      branches: 90,
    },
    './packages/core/src/services/socket-service.js': {
      branches: 90,
    },
    './packages/core/src/validation/': {
      branches: 90, functions: 90, lines: 90, statements: 90,
    },
  },
  passWithNoTests: false,
};
