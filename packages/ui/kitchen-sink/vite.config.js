import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

const pkgRoot = fileURLToPath(new URL('..', import.meta.url))

/**
 * Serves / builds the statically rendered kitchen sink (kitchen-sink/.out/*.html).
 * Run `node kitchen-sink/render.mjs` first (the npm scripts do this for you).
 */
export default defineConfig({
  root: pkgRoot,
  plugins: [tailwindcss()],
  server: { open: '/kitchen-sink/.out/index.html' },
  build: {
    outDir: 'kitchen-sink/dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: `${pkgRoot}kitchen-sink/.out/index.html`,
        shell: `${pkgRoot}kitchen-sink/.out/shell.html`,
      },
    },
  },
})
