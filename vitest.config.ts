import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        // apps/web's tsconfig keeps JSX for Next.js ("preserve"); tests compile it here.
        oxc: { jsx: { runtime: 'automatic' } },
        test: {
          name: 'unit',
          include: ['packages/**/test/**/*.test.ts', 'apps/**/test/**/*.test.ts', 'apps/**/test/**/*.test.tsx'],
          exclude: ['**/node_modules/**', '**/*.db.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'db',
          include: ['packages/**/test/**/*.db.test.ts', 'apps/**/test/**/*.db.test.ts', 'supabase/tests/**/*.db.test.ts'],
          environment: 'node',
          globalSetup: ['./supabase/tests/global-setup.ts'],
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
