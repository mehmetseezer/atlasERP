import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { tenantManager } from '../app/core/tenancy/tenant_manager.ts'

export default class TenantList extends BaseCommand {
  static commandName = 'tenant:list'
  static description = 'Kayıtlı tüm Atlas SaaS kiracılarını ve durumlarını listeler'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    const tenants = await tenantManager.listTenants()

    this.logger.info(
      '========================================================================================'
    )
    this.logger.info(`🏛️  ATLAS ERP SAAS KİRACI LİSTESİ (Toplam: ${tenants.length})`)
    this.logger.info(
      '========================================================================================'
    )

    if (tenants.length === 0) {
      this.logger.info(' Henüz kayıtlı kiracı bulunmamaktadır.')
      this.logger.info(
        ' Yeni kiracı eklemek için: node ace tenant:create --name="..." --slug="..."'
      )
      return
    }

    for (const t of tenants) {
      const companiesCount = t.companies?.length || 0
      const statusIcon = t.status === 'active' ? '🟢' : t.status === 'trial' ? '🟡' : '🔴'
      this.logger.info(
        ` ${statusIcon} [${t.slug.padEnd(12)}] ${t.name.padEnd(30)} | Plan: ${t.plan.toUpperCase().padEnd(10)} | Durum: ${t.status.toUpperCase().padEnd(9)} | Şirket: ${companiesCount} | Kota: ${t.maxUsers} kullanıcı`
      )
    }
    this.logger.info(
      '========================================================================================'
    )
  }
}
