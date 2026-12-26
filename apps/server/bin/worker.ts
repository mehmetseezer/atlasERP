/**
 * 'worker' runtime profili (PDF 3.2): outbox dispatcher (Aşama 5) kernel
 * içinde başlar. Kuyruk işçisi ve scheduler Aşama 6'da eklenecek.
 * Ayrı worker kullanılıyorsa http sürecinde ATLAS_EMBEDDED_WORKER=false yapın.
 */
import { fileURLToPath } from 'node:url'
import { ModuleInstallStore } from '@atlas/core-runtime'
import { DataTokens } from '@atlas/core-data'
import { createApplication } from '../start/kernel.ts'
import { loadEnv } from '../start/load_env.ts'
import { RESTART_EXIT_CODE, isSupervised, stopWithSupervisor, supervise } from './supervise.ts'

const MODULE_CHECK_MS = 10_000

if (isSupervised()) await work()
else supervise(fileURLToPath(import.meta.url))

async function work() {
  await loadEnv()
  const app = createApplication({ profile: 'worker' })
  app.kernel.installSignalHandlers()
  stopWithSupervisor(() => app.kernel.shutdown().finally(() => process.exit()))
  try {
    await app.kernel.boot()
    app.logger.info('worker profili READY', { health: app.modules().health(), dispatcher: app.dispatcher().started })
    const store = new ModuleInstallStore({ tx: app.container.resolve(DataTokens.Transactions), context: app.context })
    const installed = async () => (await store.list()).map((m) => `${m.id} ${m.version} ${m.state}`).join()
    const atStart = await installed()
    let previous = atStart
    // Dispatcher zamanlayıcıları süreci tutmaz (unref); bu sayaç SIGTERM/SIGINT'e kadar açık tutar. Modüller
    // değişip iki yoklama boyunca aynı kaldıysa worker da yeni modüllerle yeniden açılır.
    let busy = false
    setInterval(async () => {
      if (busy) return
      busy = true
      try {
        const now = await installed()
        if (now !== atStart && now === previous) {
          app.logger.info('modüller değişti, worker yeniden başlatılıyor')
          await app.kernel.shutdown()
          process.exit(RESTART_EXIT_CODE)
        }
        previous = now
      } catch (error) {
        app.logger.error('modül durumu okunamadı', { error })
      } finally {
        busy = false
      }
    }, MODULE_CHECK_MS)
  } catch (error) {
    app.logger.fatal('başlangıç başarısız', { error })
    process.exitCode = 1
  }
}
