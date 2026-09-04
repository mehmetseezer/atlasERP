import { BaseSchema } from '@adonisjs/lucid/schema'

export default class extends BaseSchema {
  async up() {
    this.defer(async (db) => {
      await db.rawQuery(`PRAGMA foreign_keys = OFF;`)
      await db.rawQuery(`
        CREATE TABLE IF NOT EXISTS sales_orders_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
          ref VARCHAR(255) NOT NULL UNIQUE,
          contact_id INTEGER REFERENCES contacts(id) ON DELETE RESTRICT,
          order_date DATE NOT NULL,
          status VARCHAR(30) DEFAULT 'draft',
          total_amount DECIMAL(12, 2) DEFAULT 0,
          currency_id INTEGER REFERENCES res_currencies(id) ON DELETE SET NULL,
          currency_rate DECIMAL(12, 4) DEFAULT 1.0,
          amount_total_currency DECIMAL(12, 2) DEFAULT 0,
          notes TEXT,
          created_at DATETIME NOT NULL,
          updated_at DATETIME
        );
      `)

      await db.rawQuery(`
        INSERT OR IGNORE INTO sales_orders_new (
          id, ref, contact_id, order_date, status, total_amount, currency_id, currency_rate, amount_total_currency, notes, created_at, updated_at
        )
        SELECT 
          id, ref, contact_id, order_date, status, total_amount, currency_id, currency_rate, amount_total_currency, notes, created_at, updated_at
        FROM sales_orders;
      `)

      await db.rawQuery(`DROP TABLE IF EXISTS sales_orders;`)
      await db.rawQuery(`ALTER TABLE sales_orders_new RENAME TO sales_orders;`)
      await db.rawQuery(`PRAGMA foreign_keys = ON;`)
    })
  }

  async down() {}
}
