/**
 * 'console' runtime profili (PDF 3.2): Foundation + DB + Module Runtime; HTTP,
 * worker ve scheduler başlamaz. Tam `atlas` CLI'ı Aşama 7'dedir (Bölüm 9);
 * burada yalnızca modül yaşam döngüsü komutları vardır.
 *
 *   node apps/server/bin/console.ts modules:status
 *   node apps/server/bin/console.ts modules:install <id> [--enable]
 *   node apps/server/bin/console.ts modules:enable|disable|uninstall|upgrade <id>
 *   node apps/server/bin/console.ts outbox:status
 *   node apps/server/bin/console.ts outbox:dead-letter [<olay-id> --reason "..."]
 *   node apps/server/bin/console.ts outbox:retry <olay-id>
 *   node apps/server/bin/console.ts ops:health        (ayrıntılı sağlık + metrikler)
 *
 * outbox:* komutları PDF 6.4 ve 9'daki operatör araçlarının ilk hâlidir.
 */
import { describeError } from '@atlas/kernel'
import { MessagingTokens } from '@atlas/core-messaging'
import { createApplication } from '../start/kernel.ts'

const [command = 'modules:status', id, ...flags] = process.argv.slice(2)
const app = createApplication({ profile: 'console' })

try {
  await app.kernel.boot()
  const modules = app.modules()
  const requireId = () => {
    if (!id) throw new Error(`${command} bir kimlik bekler`)
    return id
  }
  switch (command) {
    case 'modules:status':
      console.table(
        modules.status().map((s) => ({
          modül: s.id,
          sürüm: s.version ?? '-',
          kurulum: s.installState,
          runtime: s.state,
          neden: s.failure ? `${s.failure.phase}: ${s.failure.reason}` : '',
        }))
      )
      console.log(`sağlık: ${modules.health()}`)
      break
    case 'modules:install': {
      const applied = await modules.install(requireId())
      console.log(`${id} kuruldu; migration: ${applied.join(', ') || '(yok)'}`)
      if (flags.includes('--enable')) {
        await modules.enable(requireId())
        console.log(`${id} etkinleştirildi (etkisi yeniden başlatmada)`)
      }
      break
    }
    case 'modules:enable':
      await modules.enable(requireId())
      console.log(`${id} etkinleştirildi (etkisi yeniden başlatmada)`)
      break
    case 'modules:disable':
      await modules.disable(requireId())
      console.log(`${id} devre dışı (etkisi yeniden başlatmada)`)
      break
    case 'modules:uninstall':
      await modules.uninstall(requireId())
      console.log(`${id} kaldırıldı (veri korundu)`)
      break
    case 'modules:upgrade': {
      const applied = await modules.upgrade(requireId())
      console.log(`${id} güncellendi; migration: ${applied.join(', ') || '(yok)'}`)
      break
    }
    case 'ops:health': {
      const report = await app.health.run()
      console.log(JSON.stringify(report, null, 2))
      console.log(app.metrics.toPrometheus())
      if (report.status === 'failed') process.exitCode = 1
      break
    }
    case 'outbox:status': {
      const outbox = app.container.resolve(MessagingTokens.Outbox)
      const summary = await outbox.status(app.context.now())
      console.table([summary])
      break
    }
    case 'outbox:dead-letter': {
      const outbox = app.container.resolve(MessagingTokens.Outbox)
      if (id) {
        const reasonIndex = flags.indexOf('--reason')
        const reason = reasonIndex >= 0 ? (flags[reasonIndex + 1] ?? 'operatör') : 'operatör'
        if (!(await outbox.deadLetter(id, app.context.now(), reason))) throw new Error(`${id}: bekleyen olay bulunamadı`)
        console.log(`${id} dead-letter’a taşındı`)
      } else {
        console.table(
          (await outbox.list('dead')).map((r) => ({ id: r.id, olay: r.name, aggregate: r.aggregateId, deneme: r.attempts, hata: r.lastError }))
        )
      }
      break
    }
    case 'outbox:retry': {
      const outbox = app.container.resolve(MessagingTokens.Outbox)
      if (!(await outbox.retry(requireId(), app.context.now()))) throw new Error(`${id}: dead/pending olay bulunamadı`)
      console.log(`${id} yeniden kuyruğa alındı (worker teslim edecek)`)
      break
    }
    default:
      throw new Error(`bilinmeyen komut: ${command}`)
  }
} catch (error) {
  const described = describeError(error)
  console.error(`hata: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = described.exitCode
} finally {
  await app.kernel.shutdown()
}
