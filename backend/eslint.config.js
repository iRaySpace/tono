import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'coverage/**', 'src/db/database.types.ts'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        {
          prefer: 'type-imports',
          fixStyle: 'inline-type-imports',
          // `typeof import('...')` is how vi.mock's importOriginal is typed.
          disallowTypeAnnotations: false,
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/db/supabase',
                '**/db/supabase.js',
                '**/db/pool',
                '**/db/pool.js',
              ],
              message:
                'Only repositories may import a database client. Go through a service.',
            },
          ],
        },
      ],
    },
  },
  // Repositories are the one layer allowed to touch a database client. The
  // exceptions are server.ts, which owns the process lifecycle and so has to
  // close the pool on shutdown, and scripts/, which is operator tooling with no
  // request path to go through.
  {
    files: [
      'src/db/**/*.ts',
      'src/**/*.repository.ts',
      'src/server.ts',
      'src/health/**/*.ts',
      'tests/**/*.ts',
      'scripts/**/*.ts',
    ],
    rules: { 'no-restricted-imports': 'off' },
  },
  prettier,
);
