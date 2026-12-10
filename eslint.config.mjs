// @ts-check
import tseslint from 'typescript-eslint';
import nextPlugin from '@next/eslint-plugin-next';
import reactHooks from 'eslint-plugin-react-hooks';

/** Layer boundaries (see docs/ARCHITECTURE.md §4). */
const restrict = (group) => ({
  'no-restricted-imports': ['error', { patterns: [{ group, message: 'Layer boundary violation: see docs/ARCHITECTURE.md §4.' }] }],
});

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/.next/**', '**/dist/**', 'coverage/**', 'playwright-report/**', 'test-results/**', '**/next-env.d.ts'] },
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { '@next/next': nextPlugin, 'react-hooks': reactHooks },
    rules: { ...nextPlugin.configs.recommended.rules, ...nextPlugin.configs['core-web-vitals'].rules, ...reactHooks.configs.recommended.rules },
    settings: { next: { rootDir: 'apps/web' } },
  },
  { files: ['packages/core/src/domain/**'], rules: restrict(['@lumen/db', '@lumen/ai', '@lumen/core', 'react', 'next', 'next/*', 'pg', 'kysely', '../services/*', '../services']) },
  { files: ['packages/ai/**'], rules: restrict(['@lumen/db', '@lumen/core', '@lumen/core/*', 'react', 'next', 'pg', 'kysely']) },
  { files: ['packages/db/**'], rules: restrict(['@lumen/ai', '@lumen/core', '@lumen/core/*', 'react', 'next']) },
  { files: ['packages/ui/**'], rules: restrict(['@lumen/db', '@lumen/ai', '@lumen/core', '@lumen/core/*', 'next', 'next/*']) },
  // Client-reachable UI code: only pure domain helpers, never DB/AI/services.
  {
    files: ['apps/web/src/components/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@lumen/db', '@lumen/ai', '@/server/*', 'pg', 'kysely'], message: 'Client components may not import server code (docs/ARCHITECTURE.md §4).' },
            { regex: '^@lumen/core(?!/domain$)', message: 'Client components may only import the pure @lumen/core/domain module.' },
          ],
        },
      ],
    },
  },
  // Pages and actions go through services (@lumen/core), never straight to the database.
  { files: ['apps/web/src/app/**', 'apps/web/src/actions/**'], rules: restrict(['@lumen/db', 'pg', 'kysely']) },
);
