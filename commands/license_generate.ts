import fs from 'node:fs'
import path from 'node:path'
import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { licenseManager } from '../app/core/license/license_manager.ts'
import type { LicensePlan } from '../app/core/license/types.ts'

export default class LicenseGenerate extends BaseCommand {
  static commandName = 'license:generate'
  static description = 'Atlas ERP için kriptografik olarak imzalanmış ticari lisans anahtarı üretir'

  static options: CommandOptions = {
    startApp: false,
  }

  @flags.string({ description: 'Müşteri / Kurum ticari unvanı', required: true })
  declare customer: string

  @flags.string({
    description: 'Lisans paketi (community, starter, pro, enterprise, custom)',
    default: 'enterprise',
  })
  declare plan: string

  @flags.number({ description: 'Maksimum aktif kullanıcı sayısı', default: 50 })
  declare users: number

  @flags.number({ description: 'Maksimum şirket / şube sayısı', default: 5 })
  declare companies: number

  @flags.number({ description: 'Geçerlilik süresi (gün). 0 = süresiz / lifetime', default: 365 })
  declare days: number

  @flags.string({ description: 'Özel modül listesi (virgülle ayrılmış slug listesi)' })
  declare addons: string

  @flags.string({
    description: 'Çıktı dosyası yolu (varsayılan: atlas.license)',
    default: 'atlas.license',
  })
  declare out: string

  async run() {
    this.logger.info(`🔑 '${this.customer}' için ${this.plan.toUpperCase()} lisansı üretiliyor...`)

    const allowedAddons = this.addons
      ? this.addons
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined

    const license = licenseManager.generateLicense({
      customerName: this.customer,
      plan: this.plan as LicensePlan,
      maxUsers: this.users,
      maxCompanies: this.companies,
      expiresDays: this.days === 0 ? null : this.days,
      allowedAddons,
    })

    const outputPath = path.resolve(process.cwd(), this.out)
    fs.writeFileSync(outputPath, JSON.stringify(license, null, 2), 'utf-8')

    this.logger.success(`✓ Lisans dosyası başarıyla üretildi: ${outputPath}`)
    this.logger.info(`   - Tenant ID: ${license.tenantId}`)
    this.logger.info(`   - Plan: ${license.plan.toUpperCase()}`)
    this.logger.info(`   - Kullanıcı Limiti: ${license.limits.maxUsers}`)
    this.logger.info(`   - Şirket Limiti: ${license.limits.maxCompanies}`)
    this.logger.info(`   - Bitiş Tarihi: ${license.expiresAt || 'Süresiz (Perpetual)'}`)
    this.logger.info(`   - İzinli Modüller: ${license.allowedAddons.join(', ')}`)
    this.logger.info(`   - İmza: ${license.signature.slice(0, 16)}...`)
  }
}
