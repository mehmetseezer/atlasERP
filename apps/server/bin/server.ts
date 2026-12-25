/**
 * 'http' runtime profili (PDF 3.2): Foundation, DB, Module Runtime ve HTTP
 * sunucusu. AdonisJS Ignitor HTTP adaptörünü açar; Atlas Kernel AtlasProvider
 * içinde READY olduktan sonra dinlemeye başlanır. SIGTERM: yeni istek alma →
 * HTTP drain → modül shutdown (ters topolojik) → DB kapat (PDF 3.3).
 *
 * Doğrudan çalıştırılınca gözetmen olur ve sunucuyu alt süreçte açar (bin/supervise.ts).
 */
import { fileURLToPath } from 'node:url'
import { isSupervised, stopWithSupervisor, supervise } from './supervise.ts'

if (isSupervised()) await serve()
else supervise(fileURLToPath(import.meta.url))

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
    .catch((error) => {
      process.exitCode = 1
      void prettyPrintError(error)
    })
}
