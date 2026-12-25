/**
 * 'worker' runtime profili (PDF 3.2): outbox dispatcher (Aşama 5) kernel
 * içinde başlar. Kuyruk işçisi ve scheduler Aşama 6'da eklenecek.
 * Ayrı worker kullanılıyorsa http sürecinde ATLAS_EMBEDDED_WORKER=false yapın.
 */
import { createApplication } from '../start/kernel.ts'
import { loadEnv } from '../start/load_env.ts'

await loadEnv()
const app = createApplication({ profile: 'worker' })
app.kernel.installSignalHandlers()
try {
  await app.kernel.boot()
  app.logger.info('worker profili READY', { health: app.modules().health(), dispatcher: app.dispatcher().started })
  // Dispatcher zamanlayıcıları süreci tutmaz (unref); SIGTERM/SIGINT'e kadar açık tut
  setInterval(() => {}, 1 << 30)
} catch (error) {
  app.logger.fatal('başlangıç başarısız', { error })
  process.exitCode = 1
}
