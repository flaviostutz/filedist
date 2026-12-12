// ESLint 9 flat config. @stutzlab/eslint-config already exports flat-config arrays,
// so FlatCompat (needed only for legacy eslintrc configs) is not required.
import baseConfig from '@stutzlab/eslint-config';

export default [
  ...baseConfig,
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // Only the CLI adapter writes to the terminal. Everything else reports through
    // ProgressEvent (see agentme-edr-104: the application layer must not own stdout).
    files: ['src/**/*.ts'],
    ignores: ['src/adapters/cli/**', 'src/**/*.test.ts'],
    rules: { 'no-console': 'error' },
  },
  { ignores: ['dist/**', '.cache/**', 'coverage/**'] },
];
