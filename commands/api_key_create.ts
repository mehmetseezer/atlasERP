import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { apiKeyService } from '../app/core/api/api_key_service.ts'
import type { ApiScope } from '../app/core/api/types.ts'
import Tenant from '../addons/base/models/tenant.ts'

export default class ApiKeyCreate extends BaseCommand {
  static commandName = 'api-key:create'
  static description = 'Generate a new API key for external integrations and marketplaces'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'Target tenant slug', required: true })
  declare tenant: string

  @flags.string({ description: 'Human-readable key name', required: true })
  declare name: string

  @flags.string({
    description: 'Comma-separated scopes (e.g. sales:read,invoicing:write)',
    default: 'sales:read',
  })
  declare scopes: string

  @flags.number({ description: 'Rate limit per minute', default: 60 })
  declare rateLimit: number

  async run() {
    const tenantModel = await Tenant.findBy('slug', this.tenant)
    if (!tenantModel) {
      this.logger.error(`Tenant not found: ${this.tenant}`)
      return
    }

    const parsedScopes = this.scopes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean) as ApiScope[]

    const { plainKey, prefix } = await apiKeyService.createApiKey({
      tenantId: tenantModel.id,
      name: this.name,
      scopes: parsedScopes,
      rateLimitPerMinute: this.rateLimit,
    })

    this.logger.success(`API Key created (${prefix}...) for tenant '${tenantModel.slug}'`)
    this.logger.warning(`Store this key securely — it will not be shown again:\n${plainKey}`)
  }
}
