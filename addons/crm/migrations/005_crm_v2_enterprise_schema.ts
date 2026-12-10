import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * CRM v2 Enterprise Schema:
 * - crm_stages: Dynamic, reorderable sales pipeline stages
 * - crm_lost_reasons: Structured lost-deal reasons for analytics
 * - crm_lead_lines: Opportunity product/service line items (auto-transferred to Sales Order)
 * - Enriches crm_leads with code, stage_id, lost_reason_id, start_date (for Gantt/Timeline), lost_at, company_size
 */
export default class extends BaseSchema {
  async up() {
    this.schema.createTable('crm_stages', (table) => {
      table.increments('id').primary()
      table.string('slug', 50).notNullable().unique()
      table.string('name', 100).notNullable()
      table.integer('sequence').notNullable().defaultTo(10)
      table.integer('default_probability').notNullable().defaultTo(20)
      table.string('color_token', 30).notNullable().defaultTo('brand')
      table.boolean('is_won').notNullable().defaultTo(false)
      table.boolean('is_lost').notNullable().defaultTo(false)
      table.boolean('is_active').notNullable().defaultTo(true)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.createTable('crm_lost_reasons', (table) => {
      table.increments('id').primary()
      table.string('code', 50).notNullable().unique()
      table.string('name', 140).notNullable()
      table.boolean('is_active').notNullable().defaultTo(true)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.createTable('crm_lead_lines', (table) => {
      table.increments('id').primary()
      table
        .integer('lead_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('crm_leads')
        .onDelete('CASCADE')
        .index()
      table
        .integer('product_id')
        .unsigned()
        .nullable()
        .references('id')
        .inTable('product_templates')
        .onDelete('SET NULL')
      table.string('description', 255).notNullable()
      table.decimal('quantity', 12, 2).notNullable().defaultTo(1)
      table.decimal('unit_price', 12, 2).notNullable().defaultTo(0)
      table.decimal('discount_rate', 5, 2).notNullable().defaultTo(0)
      table.decimal('subtotal', 12, 2).notNullable().defaultTo(0)
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.schema.table('crm_leads', (table) => {
      table.string('code', 40).nullable().index()
      table.integer('stage_id').unsigned().nullable().index()
      table.integer('lost_reason_id').unsigned().nullable()
      table.string('start_date', 20).nullable()
      table.timestamp('lost_at').nullable()
      table.string('company_size', 40).nullable()
    })

    this.defer(async (db) => {
      const now = new Date().toISOString()

      const defaultStages = [
        {
          slug: 'new',
          name: 'Yeni Talep',
          sequence: 10,
          default_probability: 20,
          color_token: 'brand',
          is_won: false,
          is_lost: false,
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          slug: 'qualified',
          name: 'Nitelikli Aday',
          sequence: 20,
          default_probability: 40,
          color_token: 'info',
          is_won: false,
          is_lost: false,
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          slug: 'proposition',
          name: 'Teklif & Pazarlık',
          sequence: 30,
          default_probability: 70,
          color_token: 'warning',
          is_won: false,
          is_lost: false,
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          slug: 'won',
          name: 'Kazanıldı',
          sequence: 40,
          default_probability: 100,
          color_token: 'success',
          is_won: true,
          is_lost: false,
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          slug: 'lost',
          name: 'Kaybedildi',
          sequence: 50,
          default_probability: 0,
          color_token: 'danger',
          is_won: false,
          is_lost: true,
          is_active: true,
          created_at: now,
          updated_at: now,
        },
      ]

      await db.table('crm_stages').multiInsert(defaultStages)

      const defaultLostReasons = [
        {
          code: 'price',
          name: 'Fiyat / Bütçe uyumsuzluğu',
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          code: 'competitor',
          name: 'Rakip ürün veya teklif tercih edildi',
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          code: 'timing',
          name: 'Proje ertelendi veya zamanlama uymadı',
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          code: 'requirements',
          name: 'Teknik kapsam / gereksinim uyumsuzluğu',
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          code: 'no_response',
          name: 'Müşteriden geri dönüş alınamadı',
          is_active: true,
          created_at: now,
          updated_at: now,
        },
        {
          code: 'other',
          name: 'Diğer',
          is_active: true,
          created_at: now,
          updated_at: now,
        },
      ]

      await db.table('crm_lost_reasons').multiInsert(defaultLostReasons)

      // Backfill stage_id, code, start_date on existing crm_leads
      const stages = await db.from('crm_stages').select('id', 'slug')
      const stageMap = new Map<string, number>()
      for (const s of stages) {
        stageMap.set(String(s.slug), Number(s.id))
      }

      const leads = await db.from('crm_leads').select('id', 'stage', 'created_at', 'closing_date')
      const year = new Date().getFullYear()
      for (const lead of leads) {
        const stageId = stageMap.get(String(lead.stage || 'new')) || stageMap.get('new') || null
        const code = `OPP-${year}-${String(lead.id).padStart(4, '0')}`
        const createdIso = lead.created_at
          ? new Date(lead.created_at).toISOString().split('T')[0]
          : new Date().toISOString().split('T')[0]
        await db.from('crm_leads').where('id', lead.id).update({
          stage_id: stageId,
          code,
          start_date: createdIso,
        })
      }
    })
  }

  async down() {
    this.schema.table('crm_leads', (table) => {
      table.dropColumn('code')
      table.dropColumn('stage_id')
      table.dropColumn('lost_reason_id')
      table.dropColumn('start_date')
      table.dropColumn('lost_at')
      table.dropColumn('company_size')
    })
    this.schema.dropTable('crm_lead_lines')
    this.schema.dropTable('crm_lost_reasons')
    this.schema.dropTable('crm_stages')
  }
}
