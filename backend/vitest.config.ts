import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Three suites with different needs: unit and smoke run anywhere, isolation
    // needs a live `supabase start`. `npm test` runs the first two.
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          environment: 'node',
          setupFiles: ['tests/setup/env.ts'],
        },
      },
      {
        test: {
          name: 'smoke',
          include: ['tests/smoke/**/*.test.ts'],
          environment: 'node',
          setupFiles: ['tests/setup/env.ts', 'tests/setup/smoke.ts'],
        },
      },
      {
        test: {
          name: 'isolation',
          include: ['tests/isolation/**/*.test.ts'],
          environment: 'node',
          setupFiles: ['tests/setup/env.ts', 'tests/setup/isolation.ts'],
          // These share database rows, so files must not run in parallel.
          // `fileParallelism` isn't a per-project option, so the npm script
          // passes --no-file-parallelism instead.
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
