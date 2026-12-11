import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    // 1. Central Payment Terms Master
    if (!(await this.schema.hasTable('contact_payment_terms'))) {
      this.schema.createTable('contact_payment_terms', (table) => {
        table.increments('id').notNullable()
        table.string('code', 32).notNullable().unique()
        table.string('name', 120).notNullable()
        table.integer('days').notNullable().defaultTo(0)
        table.decimal('early_discount_percent', 5, 2).notNullable().defaultTo(0)
        table.integer('early_discount_days').notNullable().defaultTo(0)
        table.boolean('is_default').notNullable().defaultTo(false)
        table.boolean('is_active').notNullable().defaultTo(true)
        table.text('description').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 2. Partner Segments / Groups Master
    if (!(await this.schema.hasTable('contact_segments'))) {
      this.schema.createTable('contact_segments', (table) => {
        table.increments('id').notNullable()
        table.string('code', 32).notNullable().unique()
        table.string('name', 120).notNullable()
        table.string('partner_scope', 24).notNullable().defaultTo('all')
        table
          .integer('default_payment_term_id')
          .unsigned()
          .nullable()
          .references('id')
          .inTable('contact_payment_terms')
          .onDelete('SET NULL')
        table.decimal('default_credit_limit', 14, 2).notNullable().defaultTo(0)
        table.string('color', 24).notNullable().defaultTo('#0f6cbd')
        table.text('description').nullable()
        table.boolean('is_active').notNullable().defaultTo(true)
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 3. Extend core `contacts` table with Enterprise Business Partner columns (zero breaking changes)
    const hasBpCode = await this.schema.hasColumn('contacts', 'bp_code')
    const hasCompanyId = await this.schema.hasColumn('contacts', 'company_id')
    if (!hasBpCode) {
      this.schema.alterTable('contacts', (table) => {
        table.string('bp_code', 40).nullable().index()
        table.string('legal_name', 255).nullable()
        table.string('trade_name', 255).nullable()
        table.string('partner_category', 24).notNullable().defaultTo('organization')
        table.integer('parent_id').unsigned().nullable().index()
        table.string('job_title', 120).nullable()
        table.string('department', 120).nullable()
        table.string('mobile', 60).nullable()
        table.string('tax_office', 120).nullable()
        table.string('mersis_no', 32).nullable()
        table.string('trade_registry_no', 64).nullable()
        table.string('kep_address', 160).nullable()
        table.boolean('e_invoice_registered').notNullable().defaultTo(false)
        table.string('e_invoice_alias', 180).nullable()
        table.boolean('e_dispatch_registered').notNullable().defaultTo(false)
        table.string('industry', 120).nullable()
        table.integer('segment_id').unsigned().nullable().index()
        table.integer('payment_term_id').unsigned().nullable().index()
        table.string('currency_code', 8).notNullable().defaultTo('TRY')
        table.string('language', 8).notNullable().defaultTo('tr')
        table.integer('owner_user_id').unsigned().nullable().index()
        table.string('lifecycle_status', 24).notNullable().defaultTo('active').index()
        table.text('hold_reason').nullable()
        table.string('risk_level', 16).notNullable().defaultTo('low')
        table.integer('risk_score').notNullable().defaultTo(15)
        table.integer('data_quality_score').notNullable().defaultTo(50)
        table.string('data_quality_grade', 2).notNullable().defaultTo('C')
        if (!hasCompanyId) {
          table.integer('company_id').unsigned().nullable().index()
        }
        table.integer('created_by').unsigned().nullable()
        table.integer('updated_by').unsigned().nullable()
      })
    }

    // 4. SAP BP Roles
    if (!(await this.schema.hasTable('contact_roles'))) {
      this.schema.createTable('contact_roles', (table) => {
        table.increments('id').notNullable()
        table
          .integer('contact_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('contacts')
          .onDelete('CASCADE')
        table.string('role_code', 32).notNullable()
        table.boolean('is_active').notNullable().defaultTo(true)
        table.date('valid_from').nullable()
        table.date('valid_to').nullable()
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.unique(['contact_id', 'role_code'])
      })
    }

    // 5. Global Address Book (Multi-Address)
    if (!(await this.schema.hasTable('contact_addresses'))) {
      this.schema.createTable('contact_addresses', (table) => {
        table.increments('id').notNullable()
        table
          .integer('contact_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('contacts')
          .onDelete('CASCADE')
        table.string('label', 120).notNullable()
        table.string('address_type', 24).notNullable().defaultTo('headquarters')
        table.boolean('is_primary').notNullable().defaultTo(false)
        table.string('country', 80).notNullable().defaultTo('Türkiye')
        table.string('city', 80).nullable()
        table.string('district', 80).nullable()
        table.string('postal_code', 20).nullable()
        table.text('address_line_1').notNullable()
        table.text('address_line_2').nullable()
        table.string('phone', 60).nullable()
        table.string('email', 160).nullable()
        table.text('delivery_notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 6. Bank Accounts & IBAN (SAP BUT0BK)
    if (!(await this.schema.hasTable('contact_bank_accounts'))) {
      this.schema.createTable('contact_bank_accounts', (table) => {
        table.increments('id').notNullable()
        table
          .integer('contact_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('contacts')
          .onDelete('CASCADE')
        table.string('bank_name', 120).notNullable()
        table.string('branch_name', 120).nullable()
        table.string('branch_code', 32).nullable()
        table.string('account_holder', 180).nullable()
        table.string('iban', 42).notNullable()
        table.string('swift_bic', 20).nullable()
        table.string('currency_code', 8).notNullable().defaultTo('TRY')
        table.boolean('is_default').notNullable().defaultTo(false)
        table.boolean('is_verified').notNullable().defaultTo(false)
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 7. Partner Relationships (Oracle TCA / SAP BUT050)
    if (!(await this.schema.hasTable('contact_relationships'))) {
      this.schema.createTable('contact_relationships', (table) => {
        table.increments('id').notNullable()
        table
          .integer('source_contact_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('contacts')
          .onDelete('CASCADE')
        table
          .integer('target_contact_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('contacts')
          .onDelete('CASCADE')
        table.string('relationship_type', 32).notNullable().defaultTo('contact_person')
        table.string('role_title', 120).nullable()
        table.boolean('is_primary').notNullable().defaultTo(false)
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 8. Multi-Company / Legal Entity Views (SAP KNB1/LFB1)
    if (!(await this.schema.hasTable('contact_company_views'))) {
      this.schema.createTable('contact_company_views', (table) => {
        table.increments('id').notNullable()
        table
          .integer('contact_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('contacts')
          .onDelete('CASCADE')
        table.integer('company_id').unsigned().notNullable()
        table.string('ar_account_code', 32).nullable()
        table.string('ap_account_code', 32).nullable()
        table.integer('payment_term_override_id').unsigned().nullable()
        table.decimal('credit_limit_override', 14, 2).nullable()
        table.boolean('is_blocked').notNullable().defaultTo(false)
        table.text('block_reason').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
        table.unique(['contact_id', 'company_id'])
      })
    }

    // 9. KYC & Compliance Documents
    if (!(await this.schema.hasTable('contact_documents'))) {
      this.schema.createTable('contact_documents', (table) => {
        table.increments('id').notNullable()
        table
          .integer('contact_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('contacts')
          .onDelete('CASCADE')
        table.string('document_type', 32).notNullable().defaultTo('other')
        table.string('title', 180).notNullable()
        table.string('document_number', 80).nullable()
        table.string('file_url', 255).nullable()
        table.date('issue_date').nullable()
        table.date('expiry_date').nullable()
        table.string('verification_status', 24).notNullable().defaultTo('pending')
        table.integer('uploaded_by').unsigned().nullable()
        table.text('notes').nullable()
        table.timestamp('created_at').notNullable()
        table.timestamp('updated_at').nullable()
      })
    }

    // 10. 360° Interaction & Governance Activity Timeline
    if (!(await this.schema.hasTable('contact_activities'))) {
      this.schema.createTable('contact_activities', (table) => {
        table.increments('id').notNullable()
        table
          .integer('contact_id')
          .unsigned()
          .notNullable()
          .references('id')
          .inTable('contacts')
          .onDelete('CASCADE')
        table.string('activity_type', 32).notNullable().defaultTo('note')
        table.string('subject', 200).notNullable()
        table.text('description').nullable()
        table.integer('user_id').unsigned().nullable()
        table.text('metadata_json').nullable()
        table.timestamp('created_at').notNullable()
      })
    }
  }

  async down() {
    this.schema.dropTableIfExists('contact_activities')
    this.schema.dropTableIfExists('contact_documents')
    this.schema.dropTableIfExists('contact_company_views')
    this.schema.dropTableIfExists('contact_relationships')
    this.schema.dropTableIfExists('contact_bank_accounts')
    this.schema.dropTableIfExists('contact_addresses')
    this.schema.dropTableIfExists('contact_roles')
    this.schema.dropTableIfExists('contact_segments')
    this.schema.dropTableIfExists('contact_payment_terms')
  }
}
