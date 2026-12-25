/**
 * Module builder · kayıt tasarımı: form bölümleri, metin biçimi, birlikte benzersiz alanlar, liste sütunları ve sırası,
 * kopyalama, toplam ve fark ölçüleri; var olan kayda kural ekleme ve kaldırma. Üretilen kod gerçek uygulamada çalışır.
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

const VISIT = {
  version: 1, name: 'visit', label: 'Ziyaret', pluralLabel: 'Ziyaretler',
  fields: [
    { name: 'code', type: 'code', required: true, label: 'Kod' },
    { name: 'customer', type: 'text', required: true, label: 'Müşteri' },
    { name: 'email', type: 'text', format: 'email', label: 'E-posta', section: 'İletişim', help: 'Fatura bu adrese gider' },
    { name: 'startsOn', type: 'date', label: 'Tarih' },
    { name: 'startsAt', type: 'text', format: 'time', label: 'Saat' },
    { name: 'planned', type: 'money', label: 'Planlanan' },
    { name: 'spent', type: 'money', label: 'Harcanan' },
    { name: 'result', type: 'text', label: 'Sonuç', readOnly: true },
  ],
  title: 'customer',
  unique: [{ fields: ['customer', 'startsOn'] }],
  list: { columns: ['startsOn', 'customer', 'startsAt'], sort: { field: 'startsOn', desc: true } },
  copy: true,
  measures: [{ name: 'left', label: 'Kalan', left: 'planned', right: 'spent', op: 'minus' }],
}

describe('module builder · kayıt tasarımı', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  let companyId = ''
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const node = (...args: string[]) => {
    const r = spawnSync(process.execPath, args, { cwd: tmp, encoding: 'utf8' })
    return { ok: r.status === 0, output: r.stdout + r.stderr }
  }
  const make = (definition: object, ...flags: string[]) => {
    writeFileSync(join(tmp, 'definition.json'), JSON.stringify(definition))
    expect(atlas('make:entity', 'servis', '--from', join(tmp, 'definition.json'), ...flags), out.at(-1)).toBe(0)
  }
  const open = (over: object) => harness.dispatch<{ id: string }>('servis.create-visit.v1', { customer: 'Ayşe', ...over }, companyId)
  const typecheck = () => node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json')).output

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-design-'))
    cpSync(join(ROOT, 'addons/base'), join(tmp, 'addons/base'), { recursive: true, filter: (src) => !src.includes('node_modules') })
    writeFileSync(join(tmp, 'typecheck.json'), JSON.stringify({ extends: join(ROOT, 'tsconfig.base.json'), include: ['addons/servis/**/*.ts'], compilerOptions: { noEmit: true } }))
    expect(atlas('module:new', 'servis', '--name', 'Servis')).toBe(0)
    make(VISIT)
    // Aranabilir sütunu olmayan liste ve satırlı belgede kopyalama
    make({
      version: 1, name: 'shift', label: 'Vardiya', pluralLabel: 'Vardiyalar',
      fields: [{ name: 'day', type: 'date', required: true, label: 'Gün' }],
      lines: { fields: [{ name: 'hours', type: 'int', required: true, label: 'Saat' }] },
      copy: true,
    })
    harness = await startHttpApp({ installModules: ['base', 'servis'], env: { ATLAS_ADDONS_PATH: join(tmp, 'addons') } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden, kendi testlerinden ve modül denetiminden geçer', () => {
    expect(typecheck()).toBe('')
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp, 'addons/servis')
    expect(vitest.ok, vitest.output).toBe(true)
    expect(atlas('module:validate', 'servis', '--strict'), out.join('\n')).toBe(0)
  }, 120_000)

  it('biçimi uymayan metin reddedilir, boş bırakılabilir', async () => {
    await expect(open({ code: 'F1', email: 'ayse' })).rejects.toThrow(/Geçersiz girdi/)
    await expect(open({ code: 'F1', startsAt: '24:10' })).rejects.toThrow(/Geçersiz girdi/)
    expect(await open({ code: 'F1', email: 'ayse@ornek.com', startsAt: '09:30' })).toMatchObject({ startsAt: '09:30' })
    expect(await open({ code: 'F2' })).toMatchObject({ email: '' })
  })

  it('aynı müşteri ve tarihle ikinci kayıt açılmaz; alanlardan biri boşsa açılır', async () => {
    await open({ code: 'U1', startsOn: '2026-03-01' })
    await expect(open({ code: 'U2', startsOn: '2026-03-01' })).rejects.toThrow(/Geçersiz girdi/)
    await open({ code: 'U3', startsOn: '2026-03-02' })
    await open({ code: 'U4' })
    await open({ code: 'U5' })
    const refused = await client.post('/servis/visits', { code: 'U6', customer: 'Ayşe', startsOn: '2026-03-01' })
    expect(refused.status).toBe(422)
    expect(refused.text).toContain('aynı Müşteri + Tarih ile kayıt var')
  })

  it('form bölümlere ayrılır; sistemin yazdığı alan yeni kayıtta görünmez', async () => {
    const fresh = (await client.get('/servis/visits/new')).text
    expect(fresh).toContain('İletişim')
    expect(fresh).toContain('Fatura bu adrese gider')
    expect(fresh).toMatch(/type="email"/)
    expect(fresh).toMatch(/type="time"/)
    expect(fresh).not.toContain('Sonuç')
    const record = await open({ code: 'S1', customer: 'Deniz', planned: '100', spent: '30,5' })
    const shown = (await client.get(`/servis/visits/${record.id}`)).text
    expect(shown).toContain('Sonuç')
    expect(shown).toMatch(/<h1[^>]*>\s*Deniz/)
    expect(shown).toMatch(/69[.,]50?/)
  })

  it('kopyalama değerleri taşır, kodu ve satır kimliğini taşımaz', async () => {
    const record = await open({ code: 'K1', customer: 'Kopya A.Ş.', startsOn: '2026-05-01' })
    expect((await client.get(`/servis/visits/${record.id}`)).text).toContain(`/servis/visits/new?from=${record.id}`)
    const copy = (await client.get(`/servis/visits/new?from=${record.id}`)).text
    expect(copy).toContain('Kopya A.Ş.')
    expect(copy).not.toContain('value="K1"')
    const shift = await harness.dispatch<{ id: string; lines: Array<{ id: string }> }>('servis.create-shift.v1', { day: '2026-05-01', lines: [{ hours: 77 }] }, companyId)
    const lines = (await client.get(`/servis/shifts/new?from=${shift.id}`)).text
    expect(lines).toContain('77')
    expect(lines).not.toContain(shift.lines[0]!.id)
    expect((await client.get('/servis/visits/new?from=yok')).status).toBe(404)
  })

  it('liste seçilen sütunları seçilen sırayla gösterir', async () => {
    const page = (await client.get('/servis/visits')).text
    const at = (text: string) => page.indexOf(text)
    expect(at('01.05.2026')).toBeGreaterThan(-1)
    expect(at('01.05.2026')).toBeLessThan(at('02.03.2026'))
    expect(at('02.03.2026')).toBeLessThan(at('01.03.2026'))
    expect(page).not.toContain('Planlanan')
    expect((await client.get('/servis/shifts')).status).toBe(200)
  })

  it('var olan kayıtta kural değişince yalnızca indeks değişir', () => {
    const migrations = () => readdirSync(join(tmp, 'addons/servis/infrastructure/migrations')).sort()
    const before = migrations()
    make({ ...VISIT, unique: [{ fields: ['email'] }] }, '--update')
    const [added] = migrations().filter((f) => !before.includes(f))
    const sql = readFileSync(join(tmp, 'addons/servis/infrastructure/migrations', added!), 'utf8')
    expect(sql).toContain('DROP INDEX servis_visits_customer_starts_on_uq;')
    expect(sql).toContain("CREATE UNIQUE INDEX servis_visits_email_uq ON servis_visits (company_id, email) WHERE email <> '';")
    expect(sql).not.toMatch(/ALTER TABLE|CREATE TABLE/)
    expect(typecheck()).toBe('')
  }, 60_000)
})
