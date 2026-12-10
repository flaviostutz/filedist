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
  { ignores: ['dist/**', '.cache/**', 'coverage/**'] },
];
