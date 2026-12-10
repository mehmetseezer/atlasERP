import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * CRM Enterprise Expansion (Phase 3):
 * - Deal Rotting SLA: crm_stages.rotting_days + crm_leads.stage_entered_at
 * - Stakeholders (Buying Committee): crm_lead_stakeholders
 */
export default class extends BaseSchema {
  async up() {
    this.schema.table('crm_stages', (table) => {
      table.integer('rotting_days').notNullable().defaultTo(14)
    })

    this.schema.table('crm_leads', (table) => {
      table.timestamp('stage_entered_at').nullable()
    })

    this.schema.createTable('crm_lead_stakeholders', (table) => {
      table.increments('id').primary()
      table
        .integer('lead_id')
        .unsigned()
        .notNullable()
        .references('id')
        .inTable('crm_leads')
        .onDelete('CASCADE')
        .index()
      table.string('full_name', 140).notNullable()
      table.string('role_title', 120).nullable()
      table.string('email', 160).nullable()
      table.string('phone', 50).nullable()
      table.string('stance', 24).notNullable().defaultTo('neutral') // champion | neutral | blocker
      table.boolean('is_decision_maker').notNullable().defaultTo(false)
      table.text('notes').nullable()
      table.timestamp('created_at').notNullable()
      table.timestamp('updated_at').nullable()
    })

    this.defer(async (db) => {
      await db.from('crm_stages').whereIn('slug', ['won', 'lost']).update({ rotting_days: 0 })
      await db.from('crm_stages').where('slug', 'new').update({ rotting_days: 7 })
      await db.from('crm_stages').where('slug', 'qualified').update({ rotting_days: 14 })
      await db.from('crm_stages').where('slug', 'proposition').update({ rotting_days: 21 })

      const leads = await db.from('crm_leads').select('id', 'start_date', 'created_at')
      for (const l of leads) {
        const entered = l.start_date
          ? new Date(`${l.start_date}T09:00:00`).toISOString()
          : l.created_at || new Date().toISOString()
        await db.from('crm_leads').where('id', l.id).update({ stage_entered_at: entered })
      }
    })
  }

  async down() {
    this.schema.dropTable('crm_lead_stakeholders')
    this.schema.table('crm_leads', (table) => {
      table.dropColumn('stage_entered_at')
    })
    this.schema.table('crm_stages', (table) => {
      table.dropColumn('rotting_days')
    })
  }
}
