import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { licenseManager } from '../app/core/license/license_manager.ts'

export default class LicenseStatus extends BaseCommand {
  static commandName = 'license:status'
  static description =
    'Atlas ERP aktif lisans bilgilerini, geçerlilik durumunu ve kotaları görüntüler'

  static options: CommandOptions = {
    startApp: false,
  }

  async run() {
    try {
      const license = licenseManager.getLicense()
      const remainingDays = licenseManager.getRemainingDays()
      const isExpired = licenseManager.isExpired()

      this.logger.info('====================================================================')
      this.logger.info('🏛️  ATLAS ERP TİCARİ LİSANS DURUM RAPORU')
      this.logger.info('====================================================================')
      this.logger.info(` Kurum Unvanı    : ${license.customerName}`)
      this.logger.info(` Tenant / ID     : ${license.tenantId}`)
      this.logger.info(` Lisans Paketi   : ${license.plan.toUpperCase()}`)
      this.logger.info(` Düzenlenme      : ${license.issuedAt}`)
      this.logger.info(` Bitiş Tarihi    : ${license.expiresAt || 'Süresiz (Perpetual)'}`)

      if (isExpired) {
        this.logger.error(` ⚠️  DURUM        : LİSANS SÜRESİ DOLMUŞTUR!`)
      } else if (Number.isFinite(remainingDays)) {
        this.logger.success(` Durum           : AKTİF (Kalan Süre: ${remainingDays} gün)`)
      } else {
        this.logger.success(` Durum           : AKTİF (Süresiz Lisans)`)
      }

      this.logger.info('--------------------------------------------------------------------')
      this.logger.info(` Maksimum Kullanıcı : ${license.limits.maxUsers}`)
      this.logger.info(` Maksimum Şirket    : ${license.limits.maxCompanies}`)
      this.logger.info(` Aylık Fatura Kotası: ${license.limits.maxInvoicesPerMonth || 'Sınırsız'}`)
      this.logger.info('--------------------------------------------------------------------')
      this.logger.info(` Aktif Eklentiler (${license.allowedAddons.length}) :`)
      this.logger.info(`   ${license.allowedAddons.join(', ')}`)
      this.logger.info('--------------------------------------------------------------------')
      this.logger.info(` Kriptografik İmza: ${license.signature.slice(0, 32)}... (Doğrulandı)`)
      this.logger.info('====================================================================')
    } catch (error: any) {
      this.logger.error(`❌ Lisans doğrulanamadı: ${error.message}`)
    }
  }
}
