import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Non-destructive extension of helpdesk_tickets as Shared Work Item Core
    if (await this.schema.hasTable('helpdesk_tickets')) {
      const checks = await Promise.all([
        this.schema.hasColumn('helpdesk_tickets', 'company_id'),
        this.schema.hasColumn('helpdesk_tickets', 'work_item_type'),
        this.schema.hasColumn('helpdesk_tickets', 'lifecycle_status'),
        this.schema.hasColumn('helpdesk_tickets', 'channel'),
        this.schema.hasColumn('helpdesk_tickets', 'parent_id'),
        this.schema.hasColumn('helpdesk_tickets', 'merged_into_id'),
        this.schema.hasColumn('helpdesk_tickets', 'category'),
        this.schema.hasColumn('helpdesk_tickets', 'reopen_count'),
      ])
      const [
        hasCompanyId,
        hasWorkItemType,
        hasLifecycleStatus,
        hasChannel,
        hasParentId,
        hasMergedIntoId,
        hasCategory,
        hasReopenCount,
      ] = checks

      if (checks.some((c) => !c)) {
        this.schema.alterTable('helpdesk_tickets', (table) => {
          if (!hasCompanyId)
            table.integer('company_id').unsigned().notNullable().defaultTo(1).index()
          if (!hasWorkItemType)
            table.string('work_item_type', 20).notNullable().defaultTo('ticket').index()
          if (!hasLifecycleStatus)
            table.string('lifecycle_status', 30).notNullable().defaultTo('new').index()
          if (!hasChannel) table.string('channel', 30).notNullable().defaultTo('web')
          if (!hasParentId) table.integer('parent_id').unsigned().nullable().index()
          if (!hasMergedIntoId) table.integer('merged_into_id').unsigned().nullable().index()
          if (!hasCategory) table.string('category', 60).nullable()
          if (!hasReopenCount) table.integer('reopen_count').notNullable().defaultTo(0)
        })
      }
    }

    // 2. Case Domain Extension (Table-per-Type: Dynamics 365 / ServiceNow Case Profile)
    if (!(await this.schema.hasTable('csm_case_profiles'))) {
      this.schema.createTable('csm_case_profiles', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().defaultTo(1).index()
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .unique()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table.string('case_type', 30).notNullable().defaultTo('incident')
        table.boolean('is_major_case').notNullable().defaultTo(false)
        table.string('resolution_code', 60).nullable()
        table.text('root_cause').nullable()
        table.integer('billable_minutes').notNullable().defaultTo(0)
        table.integer('escalation_level').notNullable().defaultTo(1)
        table.string('bpf_stage', 30).notNullable().defaultTo('identify')
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 3. Ticket Domain Extension (Table-per-Type: Zendesk Ticket Profile)
    if (!(await this.schema.hasTable('csm_ticket_profiles'))) {
      this.schema.createTable('csm_ticket_profiles', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().defaultTo(1).index()
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .unique()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table.string('ticket_type', 30).notNullable().defaultTo('question')
        table.text('tags_json').notNullable().defaultTo('[]')
        table.text('cc_emails_json').notNullable().defaultTo('[]')
        table.text('custom_fields_json').notNullable().defaultTo('{}')
        table.string('via_channel', 30).notNullable().defaultTo('web')
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 4. Case Tasks (ServiceNow sn_customerservice_task)
    if (!(await this.schema.hasTable('csm_case_tasks'))) {
      this.schema.createTable('csm_case_tasks', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().defaultTo(1).index()
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .index()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table.string('code', 50).notNullable()
        table.string('title', 200).notNullable()
        table.text('description').nullable()
        table.string('assigned_to', 120).nullable()
        table.string('department', 80).nullable()
        table.string('priority', 20).notNullable().defaultTo('medium')
        table.string('status', 30).notNullable().defaultTo('open')
        table.string('due_date', 20).nullable()
        table.timestamp('completed_at').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 5. Customer & Agent Communication (Public Replies, Internal Notes, Side Conversations)
    if (!(await this.schema.hasTable('csm_messages'))) {
      this.schema.createTable('csm_messages', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().defaultTo(1).index()
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .index()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table.string('visibility', 30).notNullable().defaultTo('public').index()
        table.string('sender_type', 20).notNullable().defaultTo('agent')
        table.integer('sender_id').unsigned().nullable()
        table.string('sender_name', 120).notNullable()
        table.text('body').notNullable()
        table.string('recipient_label', 150).nullable()
        table.string('attachment_name', 200).nullable()
        table.string('attachment_path', 300).nullable()
        table.string('attachment_mime', 100).nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 6. Work Item Followers / Watchers
    if (!(await this.schema.hasTable('csm_followers'))) {
      this.schema.createTable('csm_followers', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().defaultTo(1).index()
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .index()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table.string('follower_name', 120).notNullable()
        table.string('follower_email', 150).nullable()
        table.string('follower_type', 20).notNullable().defaultTo('agent')
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }
  }

  async down() {
    // Rollback only drops new Phase 1 tables; historical helpdesk_tickets data is preserved intact.
    this.schema.dropTableIfExists('csm_followers')
    this.schema.dropTableIfExists('csm_messages')
    this.schema.dropTableIfExists('csm_case_tasks')
    this.schema.dropTableIfExists('csm_ticket_profiles')
    this.schema.dropTableIfExists('csm_case_profiles')
  }
}
