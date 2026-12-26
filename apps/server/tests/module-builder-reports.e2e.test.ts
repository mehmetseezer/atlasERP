/**
 * Module builder · rapor ve CSV: üretilen kaydın raporu süzer, gruplar, toplar ve aynı veriyi dışa aktarır.
 * Modüller var/ altındaki geçici köke kopyalanır; kayıt orada üretilir ve gerçek uygulamada çalışır.
 */
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

const VISIT = {
  version: 1,
  name: 'visit',
  label: 'Ziyaret',
  pluralLabel: 'Ziyaretler',
  fields: [
    { name: 'no', type: 'number', label: 'Ziyaret no', pattern: 'ZY-{YYYY}-{SEQ:5}' },
    { name: 'subject', type: 'text', required: true, label: 'Konu' },
    { name: 'partnerId', type: 'relation', label: 'Cari', target: 'contacts.partner' },
    { name: 'kind', type: 'select', required: true, label: 'Tür', options: [{ value: 'repair', label: 'Onarım' }, { value: 'care', label: 'Bakım' }] },
    { name: 'visitedOn', type: 'date', label: 'Ziyaret tarihi' },
    { name: 'paid', type: 'bool', label: 'Ücretli' },
    { name: 'km', type: 'int', label: 'Yol' },
  ],
  states: [{ id: 'draft', label: 'Taslak' }, { id: 'done', label: 'Bitti' }],
  transitions: [{ id: 'finish', label: 'Bitir', from: ['draft'], to: 'done' }],
  lines: {
    fields: [
      { name: 'note', type: 'text', required: true, label: 'İş' },
      { name: 'qty', type: 'decimal', required: true, label: 'Miktar' },
      { name: 'unitPrice', type: 'money', required: true, label: 'Birim fiyat' },
    ],
    amount: { quantity: 'qty', price: 'unitPrice' },
    totals: [{ field: 'amount', label: 'Tutar toplamı' }],
  },
  reports: [
    { id: 'summary', label: 'Ziyaret özeti', date: 'visitedOn' },
    { id: 'plain', label: 'Ziyaret dökümü', filters: [], groups: [], totals: [] },
  ],
}

describe('module builder · rapor ve CSV', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  let companyId = ''
  let partnerId = ''
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const generated = (definition: unknown, ...more: string[]) => {
    const path = join(tmp, 'definition.json')
    writeFileSync(path, JSON.stringify(definition))
    return atlas('make:entity', 'servis', '--from', path, ...more)
  }
  const read = (path: string) => readFileSync(join(tmp, 'addons/servis', path), 'utf8')
  // Eşzamansız: test süreci bekletilirse açık HTTP bağlantısı bu arada kapanır ve sıradaki istek düşer.
  const node = (...args: string[]) =>
    new Promise<{ ok: boolean; output: string }>((done) => {
      execFile(process.execPath, args, { cwd: tmp }, (error, stdout, stderr) => done({ ok: !error, output: stdout + stderr }))
    })
  const visit = (subject: string, more: object, price: string) =>
    harness.dispatch<{ id: string; version: number }>(
      'servis.create-visit.v1',
      { subject, kind: 'repair', paid: false, ...more, lines: [{ note: 'İş', qty: '1', unitPrice: price }] },
      companyId
    )
  const page = async (query: string) => (await client.get(`/servis/visits/reports/summary${query}`)).text
  const csv = async (path: string) => {
    const r = await client.get(path)
    expect(r.headers.get('content-type')).toContain('text/csv')
    return r.text.replace(/^\uFEFF/, '').trim().split('\r\n')
  }

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-reports-'))
    for (const id of ['base', 'contacts'])
      cpSync(join(ROOT, 'addons', id), join(tmp, 'addons', id), { recursive: true, filter: (src) => !src.includes('node_modules') })
    expect(atlas('module:new', 'servis', '--name', 'Servis'), out.at(-1)).toBe(0)
    expect(generated(VISIT), out.at(-1)).toBe(0)
    // Raporsuz, yalnızca dışa aktarma; ilişki ve seçeneksiz en küçük kayıt
    expect(atlas('make:entity', 'servis', 'tool', '--label', 'Alet', '--plural-label', 'Aletler', '--fields', 'name:text!=Ad', '--export'), out.at(-1)).toBe(0)
    // Kendi modülündeki kayda bağlanan, bayrakla verilen rapor
    expect(
      atlas(
        'make:entity', 'servis', 'loan', '--label', 'Zimmet', '--plural-label', 'Zimmetler',
        '--fields', 'person:text!=Kişi,toolId:relation(tool)!=Alet,fee:money!=Ücret,hours:decimal=Saat',
        '--reports', '[{"id":"by-person","groups":["person","toolId"]}]'
      ),
      out.at(-1)
    ).toBe(0)
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'servis'], env: { ATLAS_ADDONS_PATH: join(tmp, 'addons') } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    partnerId = (
      await harness.dispatch<{ id: string }>('contacts.create-partner.v1', { kind: 'person', name: 'Ayşe Yılmaz', countryCode: 'DE', roles: ['customer'] }, companyId)
    ).id
    await visit('Kombi', { partnerId, visitedOn: '2026-01-10', km: 10, paid: true }, '100.10')
    await visit('Klima', { partnerId, visitedOn: '2026-02-05', km: 5 }, '200.20')
    await visit('=Formül', { kind: 'care', visitedOn: '2026-02-20', paid: true }, '1000')
    await visit('Tarihsiz', { kind: 'care' }, '7')
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden, birim testlerinden ve modül denetiminden geçer', async () => {
    writeFileSync(
      join(tmp, 'typecheck.json'),
      JSON.stringify({ extends: join(ROOT, 'tsconfig.base.json'), include: ['addons/servis/**/*.ts'], compilerOptions: { noEmit: true } })
    )
    expect((await node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json'))).output).toBe('')
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = await node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp, 'addons/servis')
    expect(vitest.ok, vitest.output).toBe(true)
    expect(atlas('module:validate', 'servis', '--strict'), out.join('\n')).toBe(0)
  }, 120_000)

  it('gruplar etiketiyle ve toplamıyla görünür, grafik tablonun üstündedir', async () => {
    const text = await page('?group=partnerId')
    expect(text).toContain('Ayşe Yılmaz')
    expect(text).toContain('300,30')
    expect(text).toContain('Belirtilmemiş')
    expect(text).toContain('1.007,00')
    expect(text).toContain('1.307,30')
    expect(text.indexOf('data-type="bar"')).toBeGreaterThan(0)
    expect(text.indexOf('data-type="bar"')).toBeLessThan(text.indexOf('ax-grid__table'))
    expect(await page('?group=month')).toMatch(/data-type="area"[\s\S]*01\.2026[\s\S]*02\.2026/)
  })

  it('dönem ve süzgeç uygulanır; bilinmeyen gruplama yok sayılır', async () => {
    const february = await page('?from=2026-02-01&to=2026-02-28')
    expect(february).toContain('Klima')
    expect(february).not.toContain('Kombi')
    expect(february).not.toContain('Tarihsiz')
    const care = await page('?f_kind=care&f_paid=false&group=olmayan')
    expect(care).toContain('Tarihsiz')
    expect(care).not.toContain('Klima')
    expect(care).not.toContain('=Formül')
  })

  it('CSV ekrandaki ölçütleri uygular; sayılar virgüllüdür, formül çalışmaz', async () => {
    expect(await csv('/servis/visits/reports/summary/export?group=kind')).toEqual([
      'Tür;Kayıt;Tutar toplamı;Yol',
      'Bakım;2;1007;0',
      'Onarım;2;300,3;15',
    ])
    const rows = await csv('/servis/visits/reports/summary/export?f_kind=care&from=2026-01-01')
    expect(rows).toHaveLength(2)
    expect(rows[1]).toContain("'=Formül")
    expect(await csv('/servis/visits/export')).toHaveLength(5)
    expect(await csv('/servis/tools/export')).toEqual(['Ad'])
    expect((await client.get('/servis/loans/reports/by-person?group=toolId')).status).toBe(200)
  })

  it('rapor ve dışa aktarma ayrı izin ister; düğmeler izne göre görünür', async () => {
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'Raporcu', permissions: ['servis.visit.read', 'servis.visit.report'] }, companyId)
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name: 'Raporcu', email: 'rapor@acme.test', roleIds: [role.id], password: 'Dokum-Alan-Kisi-7' }, companyId)
    const list = (await client.get('/servis/visits')).text
    expect(list).toContain('/servis/visits/export')
    expect(list).toContain('/servis/visits/reports/plain')
    expect(await harness.query('servis.run-visit-report.v1', { report: 'plain' }, companyId, user.id)).toMatchObject({ total: { count: 4 } })
    await expect(harness.query('servis.export-visits.v1', {}, companyId, user.id)).rejects.toThrow()
    await expect(harness.query('servis.export-visit-report.v1', { report: 'plain' }, companyId, user.id)).rejects.toThrow()
  })

  it('güncelleme: rapor eklenir ve çıkarılır, bölümün tamamı kaldırılamaz', async () => {
    const saved = JSON.parse(read('builder/tool.json')) as Record<string, unknown>
    expect(saved).toMatchObject({ export: true })
    expect(generated({ ...saved, reports: [{ id: 'all' }, { id: 'other' }] }, '--update'), out.at(-1)).toBe(0)
    expect(read('registration/navigation.ts')).toContain('tools.report-other')
    expect(existsSync(join(tmp, 'addons/servis/resources/views/tools/report.edge'))).toBe(true)
    expect(generated({ ...saved, reports: [{ id: 'all' }] }, '--update'), out.at(-1)).toBe(0)
    expect(read('presentation/http/routes.ts')).not.toContain('tools.report-other')
    expect(generated({ ...saved, reports: [] }, '--update')).toBe(2)
    expect(out.at(-1)).toContain('raporların tümü')
    const { export: _export, ...none } = JSON.parse(read('builder/loan.json')) as Record<string, unknown>
    expect(generated({ ...none, reports: [] }, '--update')).toBe(2)
    // Raporsuz üretilmiş kayda rapor eklemek yalnızca kod ekler; tablo değişmez.
    expect(generated({ ...saved, reports: [{ id: 'all', groups: ['yok'] }] }, '--update')).toBe(2)
    expect(out.at(-1)).toContain('gruplama olamaz')
    expect((await node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json'))).output).toBe('')
  }, 60_000)
})
