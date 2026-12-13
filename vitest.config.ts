import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const serverOnly = fileURLToPath(new URL('./empty.js', import.meta.resolve('server-only')));

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    alias: { 'server-only': serverOnly },
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/api/**/*.test.ts'],
    restoreMocks: true,
  },
});
