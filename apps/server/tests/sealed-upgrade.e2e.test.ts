/**
 * Şifreleme öncesinden kalan e-Belge, fatura, şirket banka hesabı ve transfer kayıtları modül açılırken şifrelenir
 * (ADR-0017); okuma, tam arama ve mükellef tekilliği aynı çalışır.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { SYSTEM_PRINCIPAL } from '@atlas/kernel'
import { defineQuery } from '@atlas/sdk'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApplication } from '../start/kernel.ts'

const TCKN = '10000000146'
const IBAN = 'TR330006100519786457841326'

/** Tablo → açık metin kalmış kayıt */
const OLD: Readonly<Record<string, Record<string, string>>> = {
  edocument_documents: { receiver_vkn: TCKN },
  edocument_contents: { xml: `<cbc:ID schemeID="TCKN">${TCKN}</cbc:ID>` },
  edocument_taxpayers: { vkn: TCKN },
  finance_invoices: { tax_profile_snapshot: `{"taxId":"${TCKN}"}` },
  finance_bank_accounts: { iban: IBAN, account_no: '6457841326' },
  stock_transfers: { carrier_tax_id: TCKN, driver_national_id: TCKN },
}

describe('şifreli kolonlar · e-Belge, finans ve stoktaki eski kayıtlar', () => {
  let dir: string
  const file = () => join(dir, 'atlas.db')
  async function withApp<T>(work: (app: ReturnType<typeof createApplication>) => Promise<T>): Promise<T> {
    const app = createApplication({
      profile: 'console',
      env: { ATLAS_DB_FILE: file(), LOG_LEVEL: 'fatal', NODE_ENV: 'test', APP_KEY: 'sifreli-kolon-test-uygulama-anahtari' },
    })
    await app.kernel.boot()
    try {
      return await work(app)
    } finally {
      await app.kernel.shutdown()
    }
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-sealed-'))
    await withApp(async (app) => {
      for (const id of ['base', 'contacts', 'product', 'finance', 'stock', 'edocument']) {
        await app.modules().install(id)
        await app.modules().enable(id)
      }
    })
    const db = new Database(file())
    db.pragma('foreign_keys = OFF')
    db.pragma('ignore_check_constraints = ON')
    for (const [table, values] of Object.entries(OLD)) {
      // Zorunlu ve varsayılansız öbür kolonlar bu sınamada önemsizdir.
      const info = db.pragma(`table_info(${table})`) as Array<{ name: string; type: string; notnull: number; dflt_value: unknown }>
      const filler = info.filter((c) => c.notnull && c.dflt_value === null).map((c) => [c.name, c.type === 'INTEGER' ? 0 : '2026-01-01'])
      const currency = info.some((c) => c.name === 'currency_code') ? { currency_code: 'TRY' } : {}
      const row = { ...Object.fromEntries(filler), ...currency, id: 'eski', company_id: 'c1', ...values }
      const names = Object.keys(row)
      db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((n) => `@${n}`).join(', ')})`).run(row)
    }
    db.close()
  }, 60_000)
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('açılışta hepsi şifrelenir, mükellef tam numarayla bulunur, banka hesabı açık okunur', async () => {
    const [taxpayer, account] = await withApp((app) =>
      app.context.run({ principal: SYSTEM_PRINCIPAL, companyId: 'c1' }, async () => [
        await app.bus().ask(defineQuery<unknown, { id: string; vkn: string } | null>('edocument.get-taxpayer.v1'), { vkn: TCKN }),
        await app.bus().ask(defineQuery<unknown, { iban: string; accountNo: string }>('finance.get-bank-account.v1'), { id: 'eski' }),
      ])
    )
    expect(taxpayer).toMatchObject({ id: 'eski', vkn: TCKN })
    expect(account).toMatchObject({ iban: IBAN, accountNo: '6457841326' })

    const db = new Database(file(), { readonly: true })
    for (const [table, values] of Object.entries(OLD)) {
      const row = db.prepare(`SELECT ${Object.keys(values).join(', ')} FROM ${table}`).get() as Record<string, string>
      for (const [column, value] of Object.entries(row)) expect(value, `${table}.${column}`).toMatch(/^enc1:app:/)
    }
    db.close()
  })

  it('aynı numara ikinci kez mükellef olarak yazılamaz', () => {
    const db = new Database(file())
    db.pragma('foreign_keys = OFF')
    const row = db.prepare('SELECT * FROM edocument_taxpayers').get() as Record<string, unknown>
    const names = Object.keys(row)
    expect(() => db.prepare(`INSERT INTO edocument_taxpayers (${names.join(', ')}) VALUES (${names.map((n) => `@${n}`).join(', ')})`).run({ ...row, id: 'ikinci' })).toThrow(/UNIQUE/)
    db.close()
  })
})
