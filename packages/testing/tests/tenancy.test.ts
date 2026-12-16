import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ExecutionContext, UlidGenerator } from '@atlas/core-kernel'
import { SqliteDatabaseManager, TransactionManager, ensureCoreSchema } from '@atlas/core-data'
import { checkTenantIsolation } from '../src/index.ts'

let cleanup: (() => Promise<void>) | undefined
afterEach(async () => cleanup?.())

async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-testing-'))
  const db = new SqliteDatabaseManager({ filename: join(dir, 'a.db') })
  await db.open()
  await ensureCoreSchema(db, () => new Date())
  await db.writer.exec(`
    CREATE TABLE sales_orders (id TEXT PRIMARY KEY NOT NULL, company_id TEXT NOT NULL, number TEXT NOT NULL,
      total INTEGER NOT NULL, note TEXT, version INTEGER NOT NULL DEFAULT 1);
    CREATE INDEX sales_orders_company_idx ON sales_orders (company_id);
    CREATE TABLE sales_lines (id TEXT PRIMARY KEY NOT NULL, company_id TEXT NOT NULL,
      order_id TEXT NOT NULL REFERENCES sales_orders (id), qty INTEGER NOT NULL CHECK (qty > 0));
    CREATE INDEX sales_lines_company_idx ON sales_lines (company_id);
    CREATE TABLE sales_currencies (code TEXT PRIMARY KEY NOT NULL);`)
  const context = new ExecutionContext()
  const tx = new TransactionManager({ database: db, context, ids: new UlidGenerator() })
  cleanup = async () => {
    await db.close()
    rmSync(dir, { recursive: true, force: true })
  }
  return { db, context, tx }
}

describe('checkTenantIsolation (PDF 7.6 otomatik tenancy testi)', () => {
  it('company kapsamlı her tabloda A, B’nin satırına erişemez; veritabanında iz kalmaz', async () => {
    const { db, context, tx } = await setup()
    const report = await checkTenantIsolation({
      tx,
      context,
      tables: [
        { name: 'sales_orders', scope: 'company' },
        { name: 'sales_lines', scope: 'company' },
        { name: 'sales_currencies', scope: 'global' },
      ],
      rowFactory: { sales_lines: (id) => ({ id, order_id: 'yok', qty: 1 }) },
    })
    expect(report).toEqual({ checked: ['sales_orders', 'sales_lines'], leaks: [] })
    expect((await db.reader().get<{ n: number }>('SELECT COUNT(*) n FROM sales_orders'))!.n).toBe(0)
    expect((await db.reader().get<{ n: number }>('SELECT COUNT(*) n FROM sales_lines'))!.n).toBe(0)
  })

  it('olmayan tabloyu açık hatayla bildirir', async () => {
    const { context, tx } = await setup()
    await expect(checkTenantIsolation({ tx, context, tables: [{ name: 'sales_ghost', scope: 'company' }] })).rejects.toThrow(/tablosu yok/)
  })
})
