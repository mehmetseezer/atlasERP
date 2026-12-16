import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: [
      'apps/*/tests/**/*.test.ts',
      'core/*/tests/**/*.test.ts',
      'packages/*/tests/**/*.test.ts',
      'addons/*/tests/**/*.test.ts',
    ],
    passWithNoTests: true,
  },
})
