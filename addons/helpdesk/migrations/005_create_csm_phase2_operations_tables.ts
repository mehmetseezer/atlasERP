import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // ── Stage A: Enterprise Queue Management ────────────────────────────────
    if (!(await this.schema.hasTable('csm_queues'))) {
      this.schema.createTable('csm_queues', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table.string('code', 40).notNullable()
        table.string('name', 140).notNullable()
        table.text('description').nullable()
        table.string('queue_type', 30).notNullable().defaultTo('public')
        table.string('department', 80).nullable()
        table.boolean('is_active').notNullable().defaultTo(true)
        table.integer('max_capacity').unsigned().notNullable().defaultTo(100)
        table.string('default_priority', 20).notNullable().defaultTo('medium')
        table.text('supported_types_json').notNullable().defaultTo('["case","ticket"]')
        table.string('routing_strategy', 30).notNullable().defaultTo('least_workload')
        table.integer('fallback_queue_id').unsigned().nullable()
        table.integer('round_robin_cursor').unsigned().notNullable().defaultTo(0)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.unique(['company_id', 'code'], 'uq_csm_queues_company_code')
        table.index(['company_id', 'is_active', 'queue_type'], 'idx_csm_queues_company_active')
      })
    }

    // ── Stage B: Agent Profiles & Presence ──────────────────────────────────
    if (!(await this.schema.hasTable('csm_agent_profiles'))) {
      this.schema.createTable('csm_agent_profiles', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table.integer('user_id').unsigned().nullable().index()
        table.integer('employee_id').unsigned().nullable()
        table.string('display_name', 120).notNullable()
        table.string('email', 150).nullable()
        table.string('department', 80).nullable()
        table.string('team', 80).nullable()
        table.text('skills_json').notNullable().defaultTo('[]')
        table.text('categories_json').notNullable().defaultTo('[]')
        table.text('products_json').notNullable().defaultTo('[]')
        table.text('languages_json').notNullable().defaultTo('["tr"]')
        table.integer('max_capacity').unsigned().notNullable().defaultTo(10)
        table.integer('current_workload').unsigned().notNullable().defaultTo(0)
        table.string('presence_status', 20).notNullable().defaultTo('available')
        table.timestamp('presence_changed_at').nullable()
        table.timestamp('last_assigned_at').nullable()
        table.boolean('is_eligible').notNullable().defaultTo(true)
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.index(
          ['company_id', 'is_active', 'is_eligible', 'presence_status'],
          'idx_csm_agents_routing_lookup'
        )
      })
    }

    if (!(await this.schema.hasTable('csm_queue_members'))) {
      this.schema.createTable('csm_queue_members', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table
          .integer('queue_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_queues')
          .onDelete('CASCADE')
        table
          .integer('agent_profile_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_agent_profiles')
          .onDelete('CASCADE')
        table.string('role', 20).notNullable().defaultTo('member')
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('joined_at').notNullable()
        table.timestamp('left_at').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.index(['queue_id', 'is_active'], 'idx_csm_queue_members_active')
        table.index(['company_id', 'agent_profile_id'], 'idx_csm_queue_members_agent')
      })
    }

    if (!(await this.schema.hasTable('csm_queue_transfers'))) {
      this.schema.createTable('csm_queue_transfers', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table.integer('from_queue_id').unsigned().nullable()
        table
          .integer('to_queue_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_queues')
          .onDelete('CASCADE')
        table.string('transferred_by', 120).notNullable()
        table.text('reason').nullable()
        table.timestamp('created_at').notNullable()
        table.index(['work_item_id', 'company_id'], 'idx_csm_queue_transfers_item')
      })
    }

    if (!(await this.schema.hasTable('csm_agent_presence_logs'))) {
      this.schema.createTable('csm_agent_presence_logs', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table
          .integer('agent_profile_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_agent_profiles')
          .onDelete('CASCADE')
        table.string('from_status', 20).nullable()
        table.string('to_status', 20).notNullable()
        table.string('changed_by', 120).notNullable()
        table.integer('duration_seconds').unsigned().notNullable().defaultTo(0)
        table.timestamp('changed_at').notNullable()
        table.index(['agent_profile_id', 'changed_at'], 'idx_csm_presence_logs_agent')
      })
    }

    // ── Stage C: Unified Routing Rules & Explainable Decisions ──────────────
    if (!(await this.schema.hasTable('csm_routing_rules'))) {
      this.schema.createTable('csm_routing_rules', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table.string('name', 140).notNullable()
        table.integer('version').unsigned().notNullable().defaultTo(1)
        table.integer('priority_order').unsigned().notNullable().defaultTo(100)
        table.boolean('is_active').notNullable().defaultTo(true)
        table.string('work_item_type', 20).nullable()
        table.string('match_category', 60).nullable()
        table.string('match_priority', 20).nullable()
        table.string('match_channel', 30).nullable()
        table.text('required_skills_json').notNullable().defaultTo('[]')
        table
          .integer('target_queue_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_queues')
          .onDelete('CASCADE')
        table.string('strategy', 30).notNullable().defaultTo('weighted_score')
        table
          .text('weights_json')
          .notNullable()
          .defaultTo('{"skill":50,"workload":30,"idle":15,"priority":5}')
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.index(['company_id', 'is_active', 'priority_order'], 'idx_csm_routing_rules_eval')
      })
    }

    if (!(await this.schema.hasTable('csm_routing_decisions'))) {
      this.schema.createTable('csm_routing_decisions', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table.string('idempotency_key', 120).notNullable()
        table.integer('queue_id').unsigned().nullable()
        table.integer('routing_rule_id').unsigned().nullable()
        table.integer('routing_rule_version').unsigned().nullable()
        table.string('strategy_used', 30).notNullable()
        table.integer('selected_agent_id').unsigned().nullable()
        table.string('outcome', 30).notNullable()
        table.text('candidates_json').notNullable().defaultTo('[]')
        table.text('explanation_summary').notNullable()
        table.timestamp('decided_at').notNullable()
        table.unique(['company_id', 'idempotency_key'], 'uq_csm_routing_decisions_idempotency')
        table.index(['work_item_id', 'company_id'], 'idx_csm_routing_decisions_item')
      })
    }

    // ── Stage D: Business Calendars & SLA Policies / Instances ──────────────
    if (!(await this.schema.hasTable('csm_business_calendars'))) {
      this.schema.createTable('csm_business_calendars', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table.string('name', 120).notNullable()
        table.string('timezone', 60).notNullable().defaultTo('Europe/Istanbul')
        table.boolean('is_default').notNullable().defaultTo(false)
        table.text('working_hours_json').notNullable()
        table.text('holidays_json').notNullable().defaultTo('[]')
        table.text('special_days_json').notNullable().defaultTo('[]')
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.index(['company_id', 'is_default'], 'idx_csm_calendars_company_default')
      })
    }

    if (!(await this.schema.hasTable('csm_sla_policies'))) {
      this.schema.createTable('csm_sla_policies', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table.string('name', 140).notNullable()
        table
          .integer('calendar_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_business_calendars')
          .onDelete('RESTRICT')
        table.string('work_item_type', 20).nullable()
        table.string('priority', 20).nullable()
        table.integer('customer_id').unsigned().nullable()
        table.integer('first_response_minutes').unsigned().notNullable().defaultTo(60)
        table.integer('next_response_minutes').unsigned().notNullable().defaultTo(120)
        table.integer('resolution_minutes').unsigned().notNullable().defaultTo(480)
        table.integer('assignment_minutes').unsigned().notNullable().defaultTo(30)
        table.integer('warning_threshold_pct').unsigned().notNullable().defaultTo(80)
        table.string('escalation_target', 120).nullable()
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.index(['company_id', 'is_active', 'priority'], 'idx_csm_sla_policies_match')
      })
    }

    if (!(await this.schema.hasTable('csm_sla_instances'))) {
      this.schema.createTable('csm_sla_instances', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table
          .integer('policy_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_sla_policies')
          .onDelete('RESTRICT')
        table
          .integer('calendar_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_business_calendars')
          .onDelete('RESTRICT')
        table.string('metric_type', 30).notNullable()
        table.string('status', 20).notNullable().defaultTo('active')
        table.integer('target_business_minutes').unsigned().notNullable()
        table.timestamp('started_at').notNullable()
        table.timestamp('warning_at').notNullable()
        table.timestamp('target_at').notNullable()
        table.timestamp('paused_at').nullable()
        table.integer('total_paused_seconds').unsigned().notNullable().defaultTo(0)
        table.timestamp('completed_at').nullable()
        table.timestamp('breached_at').nullable()
        table.string('pause_reason', 120).nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.index(['work_item_id', 'company_id', 'metric_type'], 'idx_csm_sla_instances_item')
        table.index(['company_id', 'status', 'target_at'], 'idx_csm_sla_instances_monitor')
      })
    }

    // ── Stage E: Internal OLA Policies & Instances ──────────────────────────
    if (!(await this.schema.hasTable('csm_ola_policies'))) {
      this.schema.createTable('csm_ola_policies', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table.string('name', 140).notNullable()
        table.string('department', 80).notNullable()
        table.integer('queue_id').unsigned().nullable()
        table
          .integer('calendar_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_business_calendars')
          .onDelete('RESTRICT')
        table.integer('assignment_minutes').unsigned().notNullable().defaultTo(30)
        table.integer('response_minutes').unsigned().notNullable().defaultTo(60)
        table.integer('resolution_minutes').unsigned().notNullable().defaultTo(240)
        table.string('escalation_department', 80).nullable()
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.index(['company_id', 'department', 'is_active'], 'idx_csm_ola_policies_dept')
      })
    }

    if (!(await this.schema.hasTable('csm_ola_instances'))) {
      this.schema.createTable('csm_ola_instances', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table
          .integer('ola_policy_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_ola_policies')
          .onDelete('RESTRICT')
        table.integer('queue_id').unsigned().nullable()
        table.string('department', 80).notNullable()
        table.string('status', 20).notNullable().defaultTo('active')
        table.timestamp('started_at').notNullable()
        table.timestamp('target_response_at').notNullable()
        table.timestamp('target_resolution_at').notNullable()
        table.timestamp('responded_at').nullable()
        table.timestamp('completed_at').nullable()
        table.timestamp('breached_at').nullable()
        table.string('escalated_to', 80).nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.index(['work_item_id', 'company_id', 'status'], 'idx_csm_ola_instances_item')
      })
    }

    // ── Stage F: Entitlements & Service Contracts ───────────────────────────
    if (!(await this.schema.hasTable('csm_entitlements'))) {
      this.schema.createTable('csm_entitlements', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table.string('code', 50).notNullable()
        table.string('name', 150).notNullable()
        table.integer('customer_id').unsigned().notNullable().index()
        table.string('contract_number', 80).nullable()
        table.string('start_date', 20).notNullable()
        table.string('end_date', 20).notNullable()
        table.string('status', 20).notNullable().defaultTo('active')
        table.string('support_level', 30).notNullable().defaultTo('standard')
        table.text('covered_products_json').notNullable().defaultTo('[]')
        table.text('covered_assets_json').notNullable().defaultTo('[]')
        table
          .text('included_channels_json')
          .notNullable()
          .defaultTo('["web","portal","email","phone"]')
        table.string('priority_entitlement', 20).nullable()
        table.string('quota_type', 20).notNullable().defaultTo('cases')
        table.decimal('total_quota', 12, 2).notNullable().defaultTo(0)
        table.decimal('remaining_quota', 12, 2).notNullable().defaultTo(0)
        table.string('missing_policy', 30).notNullable().defaultTo('warn')
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.unique(['company_id', 'code'], 'uq_csm_entitlements_company_code')
        table.index(['company_id', 'customer_id', 'status'], 'idx_csm_entitlements_customer')
      })
    }

    if (!(await this.schema.hasTable('csm_entitlement_consumptions'))) {
      this.schema.createTable('csm_entitlement_consumptions', (table) => {
        table.increments('id')
        table.integer('company_id').unsigned().notNullable().index()
        table
          .integer('entitlement_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('csm_entitlements')
          .onDelete('CASCADE')
        table
          .integer('work_item_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('helpdesk_tickets')
          .onDelete('CASCADE')
        table.string('idempotency_key', 120).notNullable()
        table.decimal('units_consumed', 12, 2).notNullable().defaultTo(1)
        table.string('reason', 120).notNullable()
        table.string('consumed_by', 120).notNullable()
        table.timestamp('consumed_at').notNullable()
        table.unique(['company_id', 'idempotency_key'], 'uq_csm_entitlement_consumption_idem')
        table.index(['entitlement_id', 'work_item_id'], 'idx_csm_entitlement_consumption_item')
      })
    }

    // ── Non-destructive Phase 2 columns on helpdesk_tickets ─────────────────
    if (await this.schema.hasTable('helpdesk_tickets')) {
      const [hasQueue, hasAgent, hasEnt, hasRoutingStatus] = await Promise.all([
        this.schema.hasColumn('helpdesk_tickets', 'queue_id'),
        this.schema.hasColumn('helpdesk_tickets', 'assigned_agent_id'),
        this.schema.hasColumn('helpdesk_tickets', 'entitlement_id'),
        this.schema.hasColumn('helpdesk_tickets', 'routing_status'),
      ])
      if (!hasQueue || !hasAgent || !hasEnt || !hasRoutingStatus) {
        this.schema.alterTable('helpdesk_tickets', (table) => {
          if (!hasQueue) table.integer('queue_id').unsigned().nullable().index()
          if (!hasAgent) table.integer('assigned_agent_id').unsigned().nullable().index()
          if (!hasEnt) table.integer('entitlement_id').unsigned().nullable().index()
          if (!hasRoutingStatus)
            table.string('routing_status', 20).notNullable().defaultTo('unrouted').index()
        })
      }
    }
  }

  async down() {
    // Non-destructive rollback: drops only new Phase 2 tables; Phase 1 & legacy records remain intact
    this.schema.dropTableIfExists('csm_entitlement_consumptions')
    this.schema.dropTableIfExists('csm_entitlements')
    this.schema.dropTableIfExists('csm_ola_instances')
    this.schema.dropTableIfExists('csm_ola_policies')
    this.schema.dropTableIfExists('csm_sla_instances')
    this.schema.dropTableIfExists('csm_sla_policies')
    this.schema.dropTableIfExists('csm_business_calendars')
    this.schema.dropTableIfExists('csm_routing_decisions')
    this.schema.dropTableIfExists('csm_routing_rules')
    this.schema.dropTableIfExists('csm_agent_presence_logs')
    this.schema.dropTableIfExists('csm_queue_transfers')
    this.schema.dropTableIfExists('csm_queue_members')
    this.schema.dropTableIfExists('csm_agent_profiles')
    this.schema.dropTableIfExists('csm_queues')
  }
}
