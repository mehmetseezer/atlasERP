/**
 * crm modülü (Modül Kitapçığı crm; module builder ile üretildi): aday → cari → fırsat → teklif → kazanıldı,
 * kayıp nedeni zorunluluğu, kaybedilen teklif, düzenlenebilir durumlar, aktivite paneli, rapor ve pano.
 */
import { readFileSync } from 'node:fs'
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

interface Lead {
  id: string
  version: number
  status: string
  partnerId: string | null
  opportunityId: string | null
}
interface Opportunity {
  id: string
  number: string
  version: number
  status: string
  partnerId: string
  quotationId: string | null
  lines: unknown[]
}
interface Quotation {
  id: string
  version: number
  status: string
  customerId: string
  lines: Array<{ qty: string; unitPrice: string }>
}

describe('CRM · adaydan siparişe', () => {
  let harness: HttpHarness
  let client: CookieClient
  let companyId: string
  let variantId: string
  let stageId: string
  let lostReasonId: string
  let salesReasonId: string
  let partnerId: string
  let taxOfficeId: string

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(`crm.${name}.v1`, input, companyId)
  const ask = <T>(name: string, input: unknown = {}) => harness.query<T>(`crm.${name}.v1`, input, companyId)
  const lineInput = () => [{ variantId, qty: '3', unitPrice: '150' }]
  const opportunity = (over: Record<string, unknown> = {}) =>
    run<Opportunity>('create-opportunity', { name: 'Depo raf sistemi', partnerId, stageId, expectedRevenue: '450', expectedClose: '2026-03-15', lines: lineInput(), ...over })
  const quotation = (id: string) => harness.query<Quotation>('sales.get-quotation.v1', { id }, companyId)

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'crm'], env: { ATLAS_MODULE_BUILDER: 'true' } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const taxes = await harness.query<Array<{ id: string; type: string; scope: string; isActive: boolean }>>('base.list-taxes.v1', {}, companyId)
    const vat = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase')!
    const group = await harness.dispatch<{ id: string }>('product.create-tax-group.v1', { code: 'KDV', name: 'KDV', saleTaxIds: [vat.id], purchaseTaxIds: [vat.id] }, companyId)
    const product = await harness.dispatch<{ id: string; version: number; variants: Array<{ id: string }> }>(
      'product.create-product.v1',
      { code: 'RAF', name: 'Raf sistemi', type: 'stockable', uomCode: 'C62', taxGroupId: group.id },
      companyId
    )
    await harness.dispatch('product.change-lifecycle.v1', { id: product.id, version: product.version, to: 'active' }, companyId)
    variantId = product.variants[0]!.id
    await run('load-default-stages', {})
    await run('load-default-lost-reasons', {})
    stageId = (await ask<Array<{ id: string; code: string }>>('list-stages')).find((s) => s.code === '10')!.id
    lostReasonId = (await ask<Array<{ id: string }>>('list-lost-reasons'))[0]!.id
    salesReasonId = (
      await harness.dispatch<{ id: string }>('sales.save-lost-reason.v1', { code: 'FIYAT', name: 'Fiyat', isActive: true }, companyId)
    ).id
    taxOfficeId = (await harness.query<Array<{ id: string }>>('base.list-tax-offices.v1', {}, companyId))[0]!.id
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('aday cariye ve fırsata dönüşür; aşama seçilmeden fırsat açılmaz', async () => {
    let lead = await run<Lead>('create-lead', { title: 'Raf talebi', companyName: 'Delta Gıda', email: 'bilgi@delta.test', consentMarketing: false })
    lead = await run('contact-lead', { id: lead.id, version: lead.version })
    // Cari kuralı contacts'ındır; hata adayın alan adıyla söylenir.
    await expect(run('qualify-lead', { id: lead.id, version: lead.version })).rejects.toThrow(/Vergi no: /)
    const base = { title: 'Raf talebi', companyName: 'Delta Gıda', email: 'bilgi@delta.test', consentMarketing: false, taxNumber: '1234567808', taxOfficeId }
    lead = await run('update-lead', { id: lead.id, version: lead.version, ...base })
    lead = await run('qualify-lead', { id: lead.id, version: lead.version })
    expect(lead).toMatchObject({ status: 'qualified', opportunityId: null })
    partnerId = lead.partnerId!
    const partner = await harness.query<{ name: string; roles: string[] }>('contacts.get-partner.v1', { id: partnerId }, companyId)
    // sales yalnızca müşteri rolündeki cariye teklif açar; bu yüzden iki rol birlikte verilir.
    expect(partner.name).toBe('Delta Gıda')
    expect([...partner.roles].sort()).toEqual(['customer', 'prospect'])

    await expect(run('convert-lead', { id: lead.id, version: lead.version })).rejects.toThrow(/Önce şu alanları doldurup kaydedin: Fırsat aşaması/)
    // Nitelikli aday başlangıç durumunda değildir ama düzenlenebilir; silinemez.
    lead = await run('update-lead', {
      id: lead.id, version: lead.version, ...base, partnerId, stageId,
    })
    await expect(run('delete-lead', { id: lead.id })).rejects.toThrow(/Yalnızca "Yeni"/)
    lead = await run('convert-lead', { id: lead.id, version: lead.version })
    expect(lead.status).toBe('converted')
    // Aday satırsızdır; açılan fırsat boş satırla gelir.
    expect(await ask<Opportunity>('get-opportunity', { id: lead.opportunityId })).toMatchObject({ status: 'open', partnerId, lines: [] })
    await expect(
      run('update-lead', { id: lead.id, version: lead.version, title: 'x', companyName: 'x', consentMarketing: false })
    ).rejects.toThrow(/"Dönüştürüldü" durumundaki kayıt değiştirilemez/)
  })

  it('carisi seçilmiş aday için yeni cari açılmaz', async () => {
    let lead = await run<Lead>('create-lead', { title: 'İkinci talep', companyName: 'Delta Gıda', consentMarketing: false, partnerId })
    lead = await run('contact-lead', { id: lead.id, version: lead.version })
    expect(await run<Lead>('qualify-lead', { id: lead.id, version: lead.version })).toMatchObject({ status: 'qualified', partnerId })
  })

  it('fırsattan satırlarıyla teklif açılır; teklif siparişe dönünce fırsat kazanılır', async () => {
    let opp = await opportunity()
    opp = await run('quote-opportunity', { id: opp.id, version: opp.version })
    expect(opp.status).toBe('quoted')
    const quote = await quotation(opp.quotationId!)
    expect(quote).toMatchObject({ customerId: partnerId, status: 'draft' })
    expect(quote.lines).toHaveLength(1)
    const sent = await harness.dispatch<Quotation>('sales.send-quotation.v1', { id: quote.id, version: quote.version }, companyId)
    await harness.dispatch('sales.confirm-quotation.v1', { id: sent.id, version: sent.version }, companyId)
    await harness.drainOutbox()
    expect((await ask<Opportunity>('get-opportunity', { id: opp.id })).status).toBe('won')
  })

  it('kayıp nedeni olmadan fırsat kaybedilmez; kaybedilen teklif eksik alanı etkinliğe yazar', async () => {
    const plain = await opportunity()
    await expect(run('lose-opportunity', { id: plain.id, version: plain.version })).rejects.toThrow(/Kayıp nedeni/)

    const lose = async (over: Record<string, unknown>) => {
      let opp = await opportunity(over)
      opp = await run('quote-opportunity', { id: opp.id, version: opp.version })
      const quote = await quotation(opp.quotationId!)
      await harness.dispatch('sales.mark-quotation-lost.v1', { id: quote.id, version: quote.version, reasonId: salesReasonId }, companyId)
      await harness.drainOutbox()
      return ask<Opportunity>('get-opportunity', { id: opp.id })
    }
    expect((await lose({ lostReasonId })).status).toBe('lost')
    const waiting = await lose({})
    expect(waiting.status).toBe('quoted')
    const db = new Database(harness.dbFile, { readonly: true })
    const notes = db.prepare('SELECT body FROM core_activity WHERE resource_id = ?').all(waiting.id)
    db.close()
    expect(notes).toEqual([{ body: 'sales.quotation-lost.v1 geldi; "Kaybedildi" yapılamadı; boş alanlar: Kayıp nedeni.' }])
  })

  it('aktiviteler fırsatın, fırsatlar carinin ekranında görünür', async () => {
    const opp = await opportunity({ name: 'Panel denemesi' })
    await run('create-activity', { kind: 'call', subject: 'Fiyat görüşmesi', dueOn: '2026-03-01', opportunityId: opp.id, durationMin: 20 })
    const screen = (await client.get(`/crm/opportunities/${opp.id}`)).text
    expect(screen).toContain('data-panel="crm.activity-opportunity-panel"')
    expect(screen).toContain('Fiyat görüşmesi')
    expect((await client.get(`/contacts/partners/${partnerId}`)).text).toContain('Panel denemesi')
  })

  it('raporlar, CSV ve pano açılır', async () => {
    const report = await client.get('/crm/opportunities/reports/pipeline?group=stageId')
    expect(report.status).toBe(200)
    expect(report.text).toContain('İlk görüşme')
    for (const path of ['/crm/opportunities/reports/lost', '/crm/leads/reports/sources', '/crm/activities/reports/summary', '/crm/opportunities', '/crm/leads'])
      expect((await client.get(path)).status, path).toBe(200)
    const board = await client.get('/crm/pages/overview')
    expect(board.status).toBe(200)
    expect(board.text.includes('Panel denemesi')).toBe(true)
  })

  it('kayıtlar builder ile hâlâ düzenlenebilir: tanımlar koddan ayrılmamış', async () => {
    const definitions = new URL('../../../addons/crm/builder/', import.meta.url)
    for (const name of ['source', 'lost-reason', 'stage', 'campaign', 'opportunity', 'lead', 'activity']) {
      const editor = await client.get(`/_dev/builder/modules/crm/entities/${name}`)
      expect(editor.status, name).toBe(200)
      const payload = readFileSync(new URL(`${name}.json`, definitions), 'utf8')
      const preview = await client.post('/_dev/builder/preview', { kind: 'entity', module: 'crm', mode: 'update', payload }, { accept: 'application/json' })
      expect((JSON.parse(preview.text) as { files?: unknown[]; error?: string }).files ?? preview.text, name).toEqual([])
    }
  })
})
