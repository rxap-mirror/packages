import * as jsoncEslintParser from 'jsonc-eslint-parser';
import baseConfig, { dependencyChecksOptions } from '../../eslint.config.mjs';

export default [
  ...baseConfig,
  {
    files: ['package.json'],
    rules: {
      '@nx/nx-plugin-checks': 'error',
      // typescript is the workspace's compiler, loaded on demand by the capture's source index (not shipped)
      '@nx/dependency-checks': ['error', dependencyChecksOptions(['typescript'])],
    },
    languageOptions: {
      parser: jsoncEslintParser,
    },
  },
  {
    ignores: ['docs/**', 'dist/**', 'coverage/**', 'node_modules/**'],
  },
];
