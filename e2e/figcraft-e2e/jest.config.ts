/* eslint-disable */
// The e2e layer is not part of the default `test` target: it builds and publishes packages and installs a
// workspace per scenario, so it only runs through `nx run figcraft-e2e:e2e` (nx:run-commands, not @nx/jest:jest).
module.exports = {
  displayName: 'figcraft-e2e',
  testEnvironment: 'node',
  rootDir: __dirname,
  roots: ['<rootDir>/src'],
  testMatch: ['<rootDir>/src/scenarios/**/*.e2e-spec.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }],
  },
  moduleFileExtensions: ['ts', 'js', 'json'],
  globalSetup: '<rootDir>/src/support/global-setup.ts',
  globalTeardown: '<rootDir>/src/support/global-teardown.ts',
  // a scenario installs a workspace, runs generators and nx targets: minutes, not seconds
  testTimeout: 15 * 60_000,
  maxWorkers: 1,
  collectCoverage: false,
  reporters: ['default'],
};
