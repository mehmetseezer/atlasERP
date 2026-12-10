import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Senior Database Scalability Migration:
 * Adds idempotent B-Tree indexes on high-traffic foreign keys, status filters,
 * and audit lookup columns across core & ERP tables (SQLite & PostgreSQL safe).
 */
export default class extends BaseSchema {
  private readonly indexes: Array<{ name: string; table: string; columns: string }> = [
    { name: 'idx_invoices_contact_id', table: 'invoices', columns: 'contact_id' },
    { name: 'idx_invoices_type_status', table: 'invoices', columns: 'type, status' },
    { name: 'idx_invoices_payment_state', table: 'invoices', columns: 'payment_state' },
    { name: 'idx_sales_orders_contact_id', table: 'sales_orders', columns: 'contact_id' },
    { name: 'idx_sales_orders_status', table: 'sales_orders', columns: 'status' },
    { name: 'idx_purchase_orders_contact_id', table: 'purchase_orders', columns: 'contact_id' },
    { name: 'idx_purchase_orders_status', table: 'purchase_orders', columns: 'status' },
    { name: 'idx_crm_leads_stage', table: 'crm_leads', columns: 'stage' },
    { name: 'idx_crm_leads_user_id', table: 'crm_leads', columns: 'user_id' },
    { name: 'idx_stock_moves_product_id', table: 'stock_moves', columns: 'product_id' },
    { name: 'idx_project_tasks_project_id', table: 'project_tasks', columns: 'project_id' },
    { name: 'idx_audit_logs_entity', table: 'audit_logs', columns: 'entity_type, entity_id' },
    { name: 'idx_audit_logs_module', table: 'audit_logs', columns: 'module' },
    { name: 'idx_hr_leaves_emp_status', table: 'hr_leaves', columns: 'employee_id, status' },
  ]

  async up() {
    this.defer(async (db) => {
      for (const idx of this.indexes) {
        try {
          const exists = await db.schema.hasTable(idx.table)
          if (!exists) continue
          await db.rawQuery(
            `CREATE INDEX IF NOT EXISTS ${idx.name} ON ${idx.table} (${idx.columns})`
          )
        } catch {
          // Skip safely if column differs in partial test environments
        }
      }
    })
  }

  async down() {
    this.defer(async (db) => {
      for (const idx of this.indexes) {
        try {
          await db.rawQuery(`DROP INDEX IF EXISTS ${idx.name}`)
        } catch {
          // Ignore if already removed
        }
      }
    })
  }
}
