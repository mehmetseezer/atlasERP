/**
 * 'worker' runtime profili (PDF 3.2). Kuyruk işçisi, outbox dispatcher ve
 * scheduler Aşama 5-6'da bu composition root'a bağlanacak.
 */
import { createApplication } from '../start/kernel.ts'

const app = createApplication({ profile: 'worker' })
app.kernel.installSignalHandlers()
try {
  await app.kernel.boot()
  app.logger.info('worker profili READY (dispatcher/kuyruk Aşama 5-6’da eklenecek)', { health: app.modules().health() })
  // Gerçek dinleyici gelene kadar süreci SIGTERM/SIGINT'e kadar açık tut
  setInterval(() => {}, 1 << 30)
} catch (error) {
  app.logger.fatal('başlangıç başarısız', { error })
  process.exitCode = 1
}
