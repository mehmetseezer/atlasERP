import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import adonisjs from '@adonisjs/vite/client'

/**
 * Vite kökü depo köküdür: packages/ui giriş noktaları ('packages/ui/js/index.js')
 * ve uygulama Tailwind girişi aynı köke göre çözülür (ADR-0011).
 */
const repoRoot = fileURLToPath(new URL('../../', import.meta.url))

export default defineConfig({
  root: repoRoot,
  plugins: [
    tailwindcss(),
    adonisjs({
      entryPoints: ['apps/server/resources/css/app.css', 'packages/ui/js/index.js'],
      buildDirectory: 'apps/server/public/assets',
      reload: ['apps/server/resources/views/**/*.edge', 'packages/ui/views/**/*.edge', 'addons/*/resources/views/**/*.edge'],
    }),
  ],
  // Testler geliştirme sunucusunun hazırladığı paketleri bozmasın.
  ...(process.env.NODE_ENV === 'test' ? { cacheDir: 'node_modules/.vite-test' } : {}),
  // Grafik motoru sonradan istenir; önceden hazırlanmazsa ilk grafikte sayfa yeniden yüklenir.
  // Paylaşılan canlı bağlantının betiği de ayrı yüklenir; istemcisi hazır değilse ilk açılışta bağlantı kurulamaz.
  optimizeDeps: { include: ['@adonisjs/transmit-client', 'echarts/core', 'echarts/charts', 'echarts/components', 'echarts/renderers'] },
  server: {
    // Testlerde HMR websocket'i açılmaz (paralel test süreçleri port çakıştırmasın).
    ...(process.env.NODE_ENV === 'test' ? { hmr: false } : {}),
    watch: { ignored: ['**/var/**', '**/tmp/**'] },
  },
})
