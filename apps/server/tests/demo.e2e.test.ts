/**
 * `npm run demo` (ADR-0069): her modülün senaryosu gerçek komutlarla baştan sona çalışır. Modülün sözleşmesi ya da kuralı
 * değişip senaryo güncellenmezse bu test düşer. Tarih sabittir; yıl dönümünde mali yıl ve bordro da yıl değiştirir.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterAll, describe, expect, it } from 'vitest'
import { DEMO_MODULES, seedDemo } from '../demo/seed.ts'
import { demoIban, demoTckn, demoVkn } from '../demo/setup/identifiers.ts'

/** Her modülün gezilecek ana kayıtları; en az bu kadar olmalı */
const RECORDS: Readonly<Record<(typeof DEMO_MODULES)[number], Readonly<Record<string, number>>>> = {
  base: { base_users: 19, base_approval_requests: 2 },
  contacts: { contacts_partners: 21 },
  product: { product_variants: 20, product_pricelists: 4 },
  stock: { stock_transfers: 60, stock_counts: 2 },
  finance: { finance_invoices: 60, finance_payments: 30, finance_instruments: 7, finance_bank_statements: 1 },
  sales: { sales_quotations: 4, sales_orders: 30, sales_returns: 1 },
  purchase: { purchase_orders: 15, purchase_rfqs: 1, purchase_import_files: 1 },
  crm: { crm_leads: 6, crm_opportunities: 6 },
  hr: { hr_employees: 22, hr_leave_requests: 6, hr_expenses: 2 },
  assets: { assets_assets: 6, assets_depreciation_runs: 2 },
  payroll: { payroll_periods: 3, payroll_slips: 60 },
  accounting: { accounting_journal_entries: 150 },
  edocument: { edocument_documents: 30 },
  manufacturing: { manufacturing_work_orders: 9, manufacturing_mrp_suggestions: 1 },
  maintenance: { maintenance_work_orders: 5, maintenance_requests: 2 },
  quality: { quality_inspections: 8, quality_ncrs: 3, quality_capas: 2 },
  project: { project_projects: 5, project_tasks: 12, project_timesheets: 15 },
  helpdesk: { helpdesk_tickets: 6 },
  fleet: { fleet_vehicles: 3, fleet_fuel_logs: 10 },
  pos: { pos_receipts: 20, pos_shifts: 9 },
}

describe('demo verisi', () => {
  const folder = mkdtempSync(join(tmpdir(), 'atlas-demo-'))
  afterAll(() => rmSync(folder, { recursive: true, force: true }))

  it('bütün senaryolar hatasız biter ve her modülde gezilecek kayıt bırakır', async () => {
    const file = join(folder, 'atlas.db')
    const result = await seedDemo({
      now: new Date('2027-02-15T09:00:00Z'),
      env: { APP_KEY: 'test-anahtari-test-anahtari-test-anahtari-0', ATLAS_DB_FILE: file, ATLAS_STORAGE_DIR: join(folder, 'storage'), ATLAS_BACKUP_DIR: join(folder, 'backups'), ATLAS_MAIL_TRANSPORT: 'log', LOG_LEVEL: 'error' },
    })
    expect(result.failures.map((f) => `${f.name}: ${(f.error as Error).message}`)).toEqual([])
    expect(result.unfinished).toEqual([])

    const db = new Database(file, { readonly: true })
    try {
      const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
      const missing = Object.values(RECORDS).flatMap((tables) => Object.entries(tables).filter(([table, least]) => count(table) < least).map(([table, least]) => `${table}: ${count(table)} < ${least}`))
      expect(missing).toEqual([])
      // Hatadaki belgeler yalnızca bilerek bırakılan iki senaryodur
      const failed = db.prepare("SELECT kind, count(*) AS n FROM edocument_documents WHERE status = 'error' GROUP BY kind ORDER BY kind").all()
      expect(failed).toEqual([{ kind: 'efatura', n: 1 }, { kind: 'eirsaliye', n: 1 }])
    } finally {
      db.close()
    }
  }, 180_000)

  it('uydurma kimlik numaralarının kontrol hanesi doğrudur', () => {
    expect(demoVkn(1)).toMatch(/^\d{10}$/)
    const digits = [...demoTckn(11)].map(Number)
    expect(digits.slice(0, 10).reduce((a, b) => a + b, 0) % 10).toBe(digits[10])
    const iban = demoIban(5)
    const numeric = [...`${iban.slice(4)}2927${iban.slice(2, 4)}`].reduce((acc, d) => (acc * 10 + Number(d)) % 97, 0)
    expect(numeric).toBe(1)
  })
})
