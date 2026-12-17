import { defineConfig } from '@adonisjs/static'

/** Yalnızca derlenmiş varlıklar (Vite çıktısı) ve favicon sunulur; dotfile'lar gizlenir. */
const staticServerConfig = defineConfig({
  enabled: true,
  prefixes: ['/assets', '/favicon.svg', '/favicon.ico'],
  etag: true,
  lastModified: true,
  dotFiles: 'ignore',
})

export default staticServerConfig
