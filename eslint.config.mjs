import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      'docs/design/prototype/**',
      'playwright-report/**',
      'test-results/**',
      '**/dist/**',
      '**/.next/**',
      '**/.turbo/**',
      '**/.dev/**',
      '**/coverage/**',
      '.qoder/better-harness-runs/**',
      'packages/tax-rules/src/rule-metadata.generated.ts',
      'packages/tax-rules/src/rule-release.generated.ts',
      'packages/qa-fixtures/src/fixture-manifest.generated.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['scripts/**/*.mjs', 'apps/extension/scripts/**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: {
        AbortSignal: 'readonly',
        Buffer: 'readonly',
        URL: 'readonly',
        URLSearchParams: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        process: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
      },
    },
  },
);
