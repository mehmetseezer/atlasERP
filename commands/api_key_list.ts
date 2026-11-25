import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { apiKeyService } from '../app/core/api/api_key_service.ts'
import Tenant from '../addons/base/models/tenant.ts'

export default class ApiKeyList extends BaseCommand {
  static commandName = 'api-key:list'
  static description = 'List API keys for a tenant'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Target tenant slug', required: true })
  declare tenant: string

  async run() {
    const tenantModel = await Tenant.findBy('slug', this.tenant)
    if (!tenantModel) {
      this.logger.error(`Tenant not found: ${this.tenant}`)
      return
    }

    const keys = await apiKeyService.listApiKeys(tenantModel.id)
    if (keys.length === 0) {
      this.logger.info(`No API keys found for tenant '${tenantModel.slug}'.`)
      return
    }

    for (const key of keys) {
      this.logger.info(
        `[${key.isActive ? 'ACTIVE' : 'REVOKED'}] ${key.keyPrefix}... | ${key.name} | scopes=${key.scopes.join(',')} | rpm=${key.rateLimitPerMinute}`
      )
    }
  }
}
