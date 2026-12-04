/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  setupFiles: ['<rootDir>/tests/setupEnv.ts'],
  globalSetup: '<rootDir>/tests/globalSetup.ts',
  globalTeardown: '<rootDir>/tests/globalTeardown.ts',
  transform: {
    '^.+\\.ts$': 'ts-jest',
    // file-type and its dependencies ship as ES modules only; Jest needs them as CommonJS.
    '^.+\\.m?js$': [
      'babel-jest',
      { plugins: ['@babel/plugin-transform-modules-commonjs'], babelrc: false, configFile: false },
    ],
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(file-type|strtok3|token-types|peek-readable|uint8array-extras|@tokenizer|@borewit)/)',
  ],
  // file-type only exposes an "import" condition; point Jest at its Node entry (transformed above).
  moduleNameMapper: { '^file-type$': '<rootDir>/node_modules/file-type/index.js' },
  clearMocks: true,
  restoreMocks: true,
  coverageThreshold: {
    global: { statements: 85, lines: 85, functions: 80, branches: 70 },
    './src/crypto/': { statements: 100, lines: 100, functions: 100 },
    './src/middleware/auth.ts': { statements: 100, lines: 100, functions: 100, branches: 100 },
    './src/middleware/fileAccess.ts': { lines: 100, functions: 100 },
  },
  testTimeout: 30000,
  collectCoverageFrom: ['src/**/*.ts', '!src/server.ts', '!src/types.d.ts'],
  coverageReporters: ['text', 'text-summary', 'lcov', 'json-summary'],
};
