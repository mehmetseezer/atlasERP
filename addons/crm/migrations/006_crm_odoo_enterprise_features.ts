import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Odoo-Grade CRM Enterprise Expansion:
 * - crm_teams: Sales Teams with leaders and monthly revenue targets
 * - crm_tags: Structured color-coded opportunity/lead tags
 * - Enriches crm_leads with record_type ('lead' | 'opportunity'), team_id, lead_score (0..100)
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('crm_teams', (table) => {
      table.increments('id').primary()
      table.string('code', 40).notNullable().unique()
      table.string('name', 120).notNullable()
      table.string('leader_name', 120).nullable()
      table.decimal('monthly_target', 14, 2).notNullable().defaultTo(250000)
      table.string('color_token', 30).notNullable().defaultTo('brand')
      table.boolean('is_active').notNullable().defaultTo(true)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.createTable('crm_tags', (table) => {
      table.increments('id').primary()
      table.string('name', 60).notNullable().unique()
      table.string('color_token', 30).notNullable().defaultTo('brand')
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.table('crm_leads', (table) => {
      table.string('record_type', 20).notNullable().defaultTo('opportunity').index()
      table.integer('team_id').unsigned().nullable().index()
      table.integer('lead_score').notNullable().defaultTo(50)
    })

    this.defer(async (db) => {
      const now = new Date().toISOString()

      await db.table('crm_teams').multiInsert([
        {
          code: 'B2B-CORP',
          name: 'Kurumsal B2B Satış',
          leader_name: 'Elif Kaya',
          monthly_target: 1200000,
          color_token: 'brand',
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          code: 'CHANNEL',
          name: 'Bayi & Kanal Satış',
          leader_name: 'Zeynep Şahin',
          monthly_target: 650000,
          color_token: 'info',
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          code: 'INSIDE',
          name: 'İç Satış & Dijital',
          leader_name: 'Burak Demir',
          monthly_target: 350000,
          color_token: 'success',
          is_active: true,
          created_at: now,
          updated_at: now,
        },
      ])

      await db.table('crm_tags').multiInsert([
        { name: 'VIP', color_token: 'warning', created_at: now, updated_at: now },
        { name: 'Stratejik', color_token: 'brand', created_at: now, updated_at: now },
        { name: 'Yeni Müşteri', color_token: 'info', created_at: now, updated_at: now },
        { name: 'Yenileme', color_token: 'success', created_at: now, updated_at: now },
        { name: 'İhale', color_token: 'danger', created_at: now, updated_at: now },
      ])

      const firstTeam = await db.from('crm_teams').orderBy('id', 'asc').first()
      if (firstTeam) {
        await db
          .from('crm_leads')
          .whereNull('team_id')
          .update({ team_id: firstTeam.id, record_type: 'opportunity', lead_score: 65 })
      }
    })
  }

  async down() {
    this.schema.table('crm_leads', (table) => {
      table.dropColumn('record_type')
      table.dropColumn('team_id')
      table.dropColumn('lead_score')
    })
    this.schema.dropTable('crm_tags')
    this.schema.dropTable('crm_teams')
  }
}
