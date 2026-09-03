import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import QualityCheck from '../models/quality_check.ts'

export default class QualityAuditCommand extends BaseCommand {
  static commandName = 'quality:audit'
  static description = 'Tüm bekleyen ve tamamlanan kalite kontrol muayenelerini denetler ve özetler'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    this.logger.info('🔬 [Quality] Kalite Kontrol Denetim Motoru Çalıştırılıyor...')

    try {
      const allChecks = await QualityCheck.all()
      const passed = allChecks.filter((c) => c.status === 'pass').length
      const failed = allChecks.filter((c) => c.status === 'fail').length
      const pending = allChecks.filter((c) => c.status === 'none').length

      this.logger.success(`✓ Toplam Muayene: ${allChecks.length}`)
      this.logger.info(`  • Onaylanan (PASS): ${passed}`)
      this.logger.info(`  • Reddedilen (FAIL): ${failed}`)
      this.logger.info(`  • Bekleyen: ${pending}`)
    } catch (error) {
      this.logger.error(`Kalite denetimi sırasında hata: ${(error as Error).message}`)
    }
  }
}
