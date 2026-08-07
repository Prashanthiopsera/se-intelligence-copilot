/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  moduleFileExtensions: ['ts', 'js', 'json', 'node'],
  // Integration tests may involve real I/O — allow a longer timeout
  testTimeout: 60000,
  // Run integration tests serially so they share the same DB state
  // (avoids race conditions across test files)
  // Override per-run with --runInBand as needed.
};
