import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { tenantManager } from '../app/core/tenancy/tenant_manager.ts'
import type { TenantStatus } from '../app/core/tenancy/types.ts'

export default class TenantStatusCmd extends BaseCommand {
  static commandName = 'tenant:status'
  static description = 'Kiracı hesabının durumunu günceller (active, suspended, trial)'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Kiracı slug veya UUID', required: true })
  declare slug: string

  @flags.string({ description: 'Yeni durum (active, suspended, trial)', required: true })
  declare status: string

  async run() {
    try {
      const validStatuses: TenantStatus[] = ['active', 'suspended', 'trial', 'cancelled']
      if (!validStatuses.includes(this.status as TenantStatus)) {
        this.logger.error(`Geçersiz durum. İzin verilenler: ${validStatuses.join(', ')}`)
        return
      }

      const tenant = await tenantManager.findTenant(this.slug)
      if (!tenant) {
        this.logger.error(`'${this.slug}' kiracısı bulunamadı.`)
        return
      }

      tenant.status = this.status as TenantStatus
      await tenant.save()

      this.logger.success(
        `✓ '${tenant.name}' (${tenant.slug}) durumu '${tenant.status.toUpperCase()}' olarak güncellendi.`
      )
    } catch (error: any) {
      this.logger.error(`❌ Durum güncellenemedi: ${error.message}`)
    }
  }
}
