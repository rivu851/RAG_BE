export default {
  testEnvironment: 'node',
  transform: {},
  testMatch: ['**/tests/**/*.test.js'],
  setupFiles: ['<rootDir>/tests/fixtures/setup-env.js'],
  collectCoverageFrom: ['src/**/*.js', '!src/workers/index.js'],
  coverageDirectory: 'coverage',
  clearMocks: true,
};
