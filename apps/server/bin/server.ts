/**
 * 'http' runtime profili (PDF 3.2). Kernel READY olur; AdonisJS HTTP adaptörü
 * (router/middleware, Edge) Aşama 4'te bu composition root'a bağlanacak.
 */
import { createApplication } from '../start/kernel.ts'

const app = createApplication({ profile: 'http' })
app.kernel.installSignalHandlers()
try {
  await app.kernel.boot()
  app.logger.info('http profili READY (HTTP adaptörü Aşama 4’te eklenecek)', { health: app.modules().health() })
  // Gerçek dinleyici gelene kadar süreci SIGTERM/SIGINT'e kadar açık tut
  setInterval(() => {}, 1 << 30)
} catch (error) {
  app.logger.fatal('başlangıç başarısız', { error })
  process.exitCode = 1
}
