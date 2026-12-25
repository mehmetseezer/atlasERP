/**
 * Şifreleme öncesinden kalan kayıtlar: modül açılırken şifrelenir, anahtar değişince yeniden şifrelenir,
 * anahtar kaybolursa modül açılmaz (PDF 8.9).
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { SYSTEM_PRINCIPAL } from '@atlas/kernel'
import { generateFieldKey } from '@atlas/core-security'
import { defineQuery } from '@atlas/sdk'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApplication } from '../start/kernel.ts'

const TCKN = '10000000146'
const APP_KEY = 'sifreli-kolon-test-uygulama-anahtari'

describe('şifreli kolonlar · eski veri ve anahtar değişimi', () => {
  let dir: string
  const file = () => join(dir, 'atlas.db')

  /** Uygulamayı açar, işi yapar, kapatır. */
  async function withApp<T>(env: Record<string, string>, work: (app: ReturnType<typeof createApplication>) => Promise<T>): Promise<T> {
    const app = createApplication({ profile: 'console', env: { ATLAS_DB_FILE: file(), LOG_LEVEL: 'fatal', NODE_ENV: 'test', ...env } })
    await app.kernel.boot()
    try {
      return await work(app)
    } finally {
      await app.kernel.shutdown()
    }
  }
  const read = (env: Record<string, string>) =>
    withApp(env, (app) =>
      app.context.run({ principal: SYSTEM_PRINCIPAL, companyId: 'c1' }, async () => {
        const found = await app.bus().ask(defineQuery<unknown, { total: number }>('contacts.page-partners.v1'), {
          grid: { page: 1, perPage: 50, field: 'taxId', term: TCKN },
        })
        const card = await app.bus().ask(defineQuery<unknown, { nationalId: string; bankAccounts: Array<{ iban: string }> }>('contacts.get-partner.v1'), { id: 'p1' })
        return [found.total, card.nationalId, card.bankAccounts[0]!.iban]
      })
    )
  const stored = () => {
    const db = new Database(file(), { readonly: true })
    const row = db.prepare('SELECT p.national_id, b.iban FROM contacts_partners p JOIN contacts_bank_accounts b ON b.partner_id = p.id').get() as Record<string, string>
    db.close()
    return Object.values(row).map((v) => v.split(':').slice(0, 2).join(':'))
  }

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'atlas-sealed-'))
    await withApp({ APP_KEY }, async (app) => {
      for (const id of ['base', 'contacts']) {
        await app.modules().install(id)
        await app.modules().enable(id)
      }
    })
    const db = new Database(file())
    db.exec(`INSERT INTO contacts_partners (id, company_id, code, kind, name, national_id, country_code, created_at, updated_at)
             VALUES ('p1', 'c1', 'CR-1', 'person', 'Ali Veli', '${TCKN}', 'TR', '2026-01-01', '2026-01-01');
             INSERT INTO contacts_bank_accounts (id, company_id, partner_id, iban, currency_code, created_at, updated_at)
             VALUES ('b1', 'c1', 'p1', 'TR330006100519786457841326', 'TRY', '2026-01-01', '2026-01-01');`)
    db.close()
  }, 60_000)

  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('açık metin kalan değer açılışta şifrelenir; kart ve arama aynı çalışır', async () => {
    expect(await read({ APP_KEY })).toEqual([1, TCKN, 'TR330006100519786457841326'])
    expect(stored()).toEqual(['enc1:app', 'enc1:app'])
  })

  it('ayrı anahtar eklenince değerler ve arama indeksi yeni anahtara geçer', async () => {
    const keys = { APP_KEY, ATLAS_FIELD_KEYS: generateFieldKey('k1') }
    expect(await read(keys)).toEqual([1, TCKN, 'TR330006100519786457841326'])
    expect(stored()).toEqual(['enc1:k1', 'enc1:k1'])
  })

  it('anahtar kaybolursa modül açılmaz ve veriye dokunulmaz', async () => {
    const state = await withApp({ APP_KEY }, async (app) => app.modules().status().find((m) => m.id === 'contacts'))
    expect(state).toMatchObject({ state: 'FAILED', failure: { reason: expect.stringContaining('Şifre çözme anahtarı yok: "k1"') } })
    expect(stored()).toEqual(['enc1:k1', 'enc1:k1'])
  })
})
