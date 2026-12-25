/**
 * Büyüyen listelerin veritabanında sayfalanması: sayfa ve toplam, Türkçe arama, sıralama ve "yalnız kendi
 * kayıtları" kuralının toplamı da daraltması.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
interface Page {
  total: number
  page: number
  rows: Array<{ id: string; title?: string; name?: string }>
}

describe('Listeler · veritabanında sayfalama', () => {
  let harness: HttpHarness
  let client: CookieClient
  let companyId: string

  const leads = (grid: Record<string, unknown>, asUserId?: string) =>
    harness.query<Page>('crm.page-leads.v1', { grid: { page: 1, perPage: 50, ...grid } }, companyId, asUserId)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'crm'] })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const lead = await harness.dispatch<{ id: string }>(
      'crm.create-lead.v1',
      { title: 'Aday', companyName: 'Örnek' },
      companyId
    )
    const partner = await harness.dispatch<{ id: string }>(
      'contacts.create-partner.v1',
      { kind: 'company', name: 'Örnek GmbH', countryCode: 'DE', roles: ['customer'] },
      companyId
    )
    const db = new Database(harness.dbFile)
    // İlk kayıt kopyalanır: 120 aday (üçü "Işık", onu başka sorumluda) ve 60 cari.
    const copy = (table: string, id: string, count: number, change: (i: number) => Record<string, unknown>) => {
      const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as Record<string, unknown>
      const columns = Object.keys(row)
      const insert = db.prepare(
        `INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`
      )
      for (let i = 1; i <= count; i++) insert.run(...Object.values({ ...row, ...change(i) }))
    }
    copy('crm_leads', lead.id, 119, (i) => ({
      id: `lead-${i}`,
      number: `T-${i}`,
      company_name: i <= 3 ? 'IŞIK Tekstil' : 'Örnek',
      owner_id: i <= 10 ? 'temsilci' : 'baska',
    }))
    copy('contacts_partners', partner.id, 60, (i) => ({
      id: `partner-${i}`,
      code: `T-${i}`,
      name: `Cari ${String(i).padStart(2, '0')}`,
    }))
    db.close()
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('her kayıt tam bir sayfada görünür; sınır dışı sayfa son sayfadır', async () => {
    const pages = await Promise.all([1, 2, 3].map((page) => leads({ page })))
    expect(pages.map((p) => [p.total, p.rows.length])).toEqual([
      [120, 50],
      [120, 50],
      [120, 20],
    ])
    expect(new Set(pages.flatMap((p) => p.rows.map((r) => r.id))).size).toBe(120)
    expect(await leads({ page: 40 })).toMatchObject({ page: 3 })
  })

  it('arama Türkçe harfleri tanır', async () => {
    expect((await leads({ field: 'companyName', term: 'ışık' })).total).toBe(3)
    expect((await leads({ field: 'companyName', term: 'isik' })).total).toBe(0)
  })

  it('yalnız kendi kayıtlarını gören kullanıcıda toplam da daralır', async () => {
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'Temsilci', permissions: ['crm.lead.read'] }, companyId)
    const user = await harness.dispatch<{ id: string }>(
      'base.create-user.v1',
      { name: 'Temsilci', email: 'temsilci@acme.test', password: ADMIN.password },
      companyId
    )
    await harness.dispatch('base.set-user-roles.v1', { userId: user.id, roleIds: [role.id] }, companyId)
    const db = new Database(harness.dbFile)
    db.prepare("UPDATE crm_leads SET owner_id = ? WHERE owner_id = 'temsilci'").run(user.id)
    db.close()
    expect((await leads({ mine: true }, user.id)).total).toBe(10)
    // Sorumlusuz ilk aday da görünür.
    expect((await leads({}, user.id)).total).toBe(11)
    expect((await leads({ field: 'companyName', term: 'ışık' }, user.id)).total).toBe(3)
    expect((await leads({ field: 'companyName', term: 'örnek' }, user.id)).total).toBe(8)
  })

  it('cari listesi ada göre sıralı sayfalanır ve ekranda ikinci sayfa açılır', async () => {
    const second = (await client.get('/contacts/partners?page=2')).text
    expect(second).toContain('Cari 55')
    expect(second).not.toContain('Cari 05')
  })
})
