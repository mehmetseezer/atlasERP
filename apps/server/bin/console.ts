/**
 * 'console' runtime profili (PDF 3.2): Foundation + DB + Module Runtime; HTTP,
 * worker ve scheduler başlamaz. Tam `atlas` CLI'ı Aşama 7'dedir (Bölüm 9);
 * burada yalnızca modül yaşam döngüsü komutları vardır.
 *
 *   node apps/server/bin/console.ts modules:status
 *   node apps/server/bin/console.ts modules:install <id> [--enable]
 *   node apps/server/bin/console.ts modules:enable|disable|uninstall|upgrade <id>
 */
import { describeError } from '@atlas/kernel'
import { createApplication } from '../start/kernel.ts'

const [command = 'modules:status', id, ...flags] = process.argv.slice(2)
const app = createApplication({ profile: 'console' })

try {
  await app.kernel.boot()
  const modules = app.modules()
  const requireId = () => {
    if (!id) throw new Error(`${command} bir modül kimliği bekler`)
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
