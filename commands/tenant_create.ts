import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { tenantManager } from '../app/core/tenancy/tenant_manager.ts'
import type { LicensePlan } from '../app/core/license/types.ts'

export default class TenantCreate extends BaseCommand {
  static commandName = 'tenant:create'
  static description =
    'Yeni bir kurumsal kiracı (SaaS Tenant) hesabı ve varsayılan şirketini oluşturur'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Müşteri / Kurum ticari unvanı', required: true })
  declare name: string

  @flags.string({ description: 'Tekil subdomain veya slug (örn: acme)', required: true })
  declare slug: string

  @flags.string({
    description: 'Abonelik planı (community, starter, pro, enterprise)',
    default: 'starter',
  })
  declare plan: string

  @flags.string({ description: 'Özel alan adı (CNAME / custom domain, örn: erp.acme.com)' })
  declare domain: string

  @flags.number({ description: 'Ücretsiz deneme süresi (gün)', default: 14 })
  declare trialDays: number

  @flags.number({ description: 'Maksimum kullanıcı kotası' })
  declare users: number

  @flags.number({ description: 'Maksimum şirket / şube kotası' })
  declare companies: number

  async run() {
    this.logger.info(`🏢 '${this.name}' (${this.slug}) kiracı hesabı oluşturuluyor...`)

    try {
      const tenant = await tenantManager.createTenant({
        name: this.name,
        slug: this.slug,
        customDomain: this.domain || null,
        plan: this.plan as LicensePlan,
        trialDays: this.trialDays > 0 ? this.trialDays : null,
        maxUsers: this.users,
        maxCompanies: this.companies,
      })

      this.logger.success(`✓ Kiracı hesabı başarıyla oluşturuldu!`)
      this.logger.info(`   - Tenant UUID  : ${tenant.uuid}`)
      this.logger.info(`   - Slug / Alan Adı: ${tenant.slug}.atlaserp.com`)
      if (tenant.customDomain) {
        this.logger.info(`   - Özel Domain  : ${tenant.customDomain}`)
      }
      this.logger.info(`   - Plan         : ${tenant.plan.toUpperCase()}`)
      this.logger.info(`   - Durum        : ${tenant.status.toUpperCase()}`)
      this.logger.info(
        `   - Deneme Bitişi: ${tenant.trialEndsAt ? tenant.trialEndsAt.toISODate() : 'Yok'}`
      )
      this.logger.info(`   - Kullanıcı Limiti: ${tenant.maxUsers}`)
      this.logger.info(`   - Şirket Limiti   : ${tenant.maxCompanies}`)
    } catch (error: any) {
      this.logger.error(`❌ Kiracı oluşturulamadı: ${error.message}`)
    }
  }
}
