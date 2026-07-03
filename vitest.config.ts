import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    coverage: {
      provider: 'v8',
      include: ['src/scanners/**', 'src/util/**', 'src/rules/**', 'src/index/**'],
      exclude: ['**/*.d.ts', '**/README.md'],
      thresholds: {
        lines: 80,
        branches: 70,
        functions: 80,
        statements: 80,
      },
      reporter: ['text', 'json', 'html'],
    },
    reporters: ['default'],
    outputFile: {
      json: './coverage/coverage.json',
      html: './coverage/html/index.html',
    },
  },
});
