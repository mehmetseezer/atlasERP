/**
 * 'http' runtime profili (PDF 3.2): Foundation, DB, Module Runtime ve HTTP
 * sunucusu. AdonisJS Ignitor HTTP adaptörünü açar; Atlas Kernel AtlasProvider
 * içinde READY olduktan sonra dinlemeye başlanır. SIGTERM: yeni istek alma →
 * HTTP drain → modül shutdown (ters topolojik) → DB kapat (PDF 3.3).
 *
 * Doğrudan çalıştırılınca gözetmen olur ve sunucuyu alt süreçte açar (bin/supervise.ts). ATLAS_EMBEDDED_WORKER tanımlı
 * değilse olay, iş ve zamanlama işçileri ikinci bir alt süreçte (bin/worker.ts) çalışır: ağır iş web isteklerini bekletmez.
 */
import { fileURLToPath } from 'node:url'
import { loadEnv } from '../start/load_env.ts'
import { READY_MESSAGE, isSupervised, stopWithSupervisor, supervise } from './supervise.ts'

if (isSupervised()) await serve()
else {
  await loadEnv()
  const separate = !process.env.ATLAS_EMBEDDED_WORKER
  if (separate) process.env.ATLAS_EMBEDDED_WORKER = 'false'
  supervise(fileURLToPath(import.meta.url), separate ? { companion: fileURLToPath(new URL('./worker.ts', import.meta.url)) } : {})
}

async function serve() {
  const { Ignitor, prettyPrintError } = await import('@adonisjs/core/ignitor')
  // Node'un yerel TypeScript desteğiyle çalışıyoruz; adonisrc derlenmiş .js olarak aranmasın diye doğrudan verilir.
  const { default: rcContents } = await import('../adonisrc.ts')

  const APP_ROOT = new URL('../', import.meta.url)

  const IMPORTER = (filePath: string) => {
    if (filePath.startsWith('./') || filePath.startsWith('../')) {
      return import(new URL(filePath, APP_ROOT).href)
    }
    return import(filePath)
  }

  new Ignitor(APP_ROOT, { importer: IMPORTER })
    .tap((app) => {
      app.rcContents(rcContents)
      app.booting(async () => {
        await import('../start/env.ts')
      })
      app.listen('SIGTERM', () => app.terminate())
      app.listenIf(app.managedByPm2, 'SIGINT', () => app.terminate())
      stopWithSupervisor(() => app.terminate())
    })
    .httpServer()
    .start()
    .then(() => process.send?.(READY_MESSAGE))
    .catch((error) => {
      process.exitCode = 1
      void prettyPrintError(error)
    })
}
