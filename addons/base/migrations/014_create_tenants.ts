import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Tenants Table
    const hasTenants = await this.schema.hasTable('tenants')
    if (!hasTenants) {
      this.schema.createTable('tenants', (table) => {
        table.increments('id').primary()
        table.string('uuid', 36).notNullable().unique()
        table.string('name', 150).notNullable()
        table.string('slug', 63).notNullable().unique() // Subdomain identifier (e.g. 'acme')
        table.string('custom_domain', 255).nullable().unique() // Custom CNAME (e.g. 'erp.acme.com')
        table.string('plan', 50).notNullable().defaultTo('community') // community, starter, pro, enterprise, custom
        table.string('status', 30).notNullable().defaultTo('active') // active, trial, suspended, cancelled
        table.string('database_name', 100).nullable() // Dedicated DB identifier
        table.string('schema_name', 100).nullable() // Dedicated schema identifier
        table.integer('max_users').notNullable().defaultTo(10)
        table.integer('max_companies').notNullable().defaultTo(1)
        table.timestamp('trial_ends_at').nullable()
        table.string('subscription_id', 100).nullable()
        table.text('settings').nullable() // JSON metadata (branding, theme, locale)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 2. Add tenant_id to companies table if not present
    const hasCompanies = await this.schema.hasTable('companies')
    if (hasCompanies) {
      const hasTenantCol = await this.schema.hasColumn('companies', 'tenant_id')
      if (!hasTenantCol) {
        this.schema.alterTable('companies', (table) => {
          table.integer('tenant_id').unsigned().nullable()
        })
      }
    }
  }

  async down() {
    const hasCompanies = await this.schema.hasTable('companies')
    if (hasCompanies) {
      const hasTenantCol = await this.schema.hasColumn('companies', 'tenant_id')
      if (hasTenantCol) {
        this.schema.alterTable('companies', (table) => {
          table.dropColumn('tenant_id')
        })
      }
    }

    const hasTenants = await this.schema.hasTable('tenants')
    if (hasTenants) {
      this.schema.dropTable('tenants')
    }
  }
}
