/** @type {import('jest').Config} */
module.exports = {
  rootDir: '.',
  testEnvironment: 'node',
  roots: ['<rootDir>/test', '<rootDir>/src'],
  testMatch: ['**/*.spec.ts'],
  setupFiles: ['<rootDir>/test/setup-env.ts'],
  transform: {
    '^.+\\.(t|j)s$': [
      '@swc/jest',
      {
        jsc: {
          parser: { syntax: 'typescript', decorators: true },
          transform: { legacyDecorator: true, decoratorMetadata: true },
          target: 'es2022',
        },
        module: { type: 'commonjs' },
      },
    ],
  },
  moduleNameMapper: {
    '^@george/shared$': '<rootDir>/../../packages/shared/src/index.ts',
  },
  moduleFileExtensions: ['ts', 'js', 'json'],
  // NestJS 12 publishes ESM-only packages; compile first-party ESM deps to
  // CommonJS for Jest (pnpm nests real paths under node_modules/.pnpm).
  transformIgnorePatterns: ['/node_modules/(?!\\.pnpm/(?:@nestjs\\+|@nestjs/)|@nestjs/)'],
  clearMocks: true,
  testTimeout: 30000,
};
