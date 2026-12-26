/**
 * Modül Oluşturucu · sorgu tasarımcısı: kendi kaydı olmayan "Raporlar" modülü başka iki modülün tablolarını birleştirir.
 * Sonuç kullanıcının izinleriyle okunur; tasarım ekranı önizler ve yazar.
 */
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { run } from '@atlas/cli'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const JOB = {
  version: 1,
  name: 'job',
  label: 'İş',
  pluralLabel: 'İşler',
  fields: [
    { name: 'subject', type: 'text', required: true, label: 'Konu' },
    { name: 'partnerId', type: 'relation', label: 'Cari', target: 'contacts.partner' },
    { name: 'price', type: 'money', label: 'Bedel' },
  ],
}
const LINK = { as: 'partner', source: 'contacts.partner', from: 'partnerId', to: 'id', label: 'Cari' }
const query = (id: string, title: string, from: string, links: object[], block: object) => ({
  version: 1,
  id,
  title,
  joins: [{ id: 'birlesik-sorgu', label: title, from, links }],
  blocks: [{ source: 'birlesik-sorgu', ...block }],
})
const LIST = query('isler', 'İşler ve carileri', 'servis.job', [LINK], { type: 'data-table', columns: ['subject', 'partner.name', 'price'], sort: '-price' })
const REPORT = query('cari-isleri', 'Cari başına iş', 'contacts.partner', [{ as: 'job', source: 'servis.job', from: 'id', to: 'partnerId', label: 'İş' }], {
  type: 'summary',
  groups: ['name'],
  values: [{ field: 'job.price' }, { field: 'job.price', calc: 'max' }],
})

describe('modül oluşturucu · sorgu tasarımcısı', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  let companyId = ''
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const from = (command: string, module: string, definition: unknown) => {
    const path = join(tmp, 'definition.json')
    writeFileSync(path, JSON.stringify(definition))
    return atlas(command, module, '--from', path)
  }
  const file = (path: string) => join(tmp, 'addons/raporlar', path)
  const node = (...args: string[]) =>
    new Promise<{ ok: boolean; output: string }>((done) => {
      execFile(process.execPath, args, { cwd: tmp }, (error, stdout, stderr) => done({ ok: !error, output: stdout + stderr }))
    })
  const post = (path: string, fields: Record<string, string>) => client.post(`/_dev/builder/${path}`, fields)

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-queries-'))
    for (const id of ['base', 'contacts'])
      cpSync(join(ROOT, 'addons', id), join(tmp, 'addons', id), { recursive: true, filter: (src) => !src.includes('node_modules') })
    for (const [id, name] of [['servis', 'Servis'], ['raporlar', 'Raporlar']] as const) expect(atlas('module:new', id, '--name', name), out.at(-1)).toBe(0)
    // npm install'ın kuracağı çalışma alanı bağlantısı
    mkdirSync(join(tmp, 'node_modules/@atlas'), { recursive: true })
    symlinkSync(join(tmp, 'addons/servis'), join(tmp, 'node_modules/@atlas/addon-servis'), 'junction')
    expect(from('make:entity', 'servis', JOB), out.at(-1)).toBe(0)
    expect(from('make:page', 'raporlar', LIST), out.at(-1)).toBe(0)
    expect(from('make:page', 'raporlar', REPORT), out.at(-1)).toBe(0)
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'servis', 'raporlar'],
      env: { ATLAS_ADDONS_PATH: join(tmp, 'addons'), ATLAS_MODULE_BUILDER: 'true' },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const partner = (name: string) => harness.dispatch<{ id: string }>('contacts.create-partner.v1', { kind: 'person', name, countryCode: 'DE', roles: ['customer'] }, companyId)
    const [first] = [await partner('Ayşe Yılmaz'), await partner('Can Demir')]
    const job = (input: object) => harness.dispatch('servis.create-job.v1', input, companyId)
    await job({ subject: 'Kombi', partnerId: first.id, price: '100.50' })
    await job({ subject: 'Klima', partnerId: first.id, price: '2000' })
    await job({ subject: 'Filtre', price: '40' })
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden, birim testlerinden ve modül denetiminden geçer', async () => {
    writeFileSync(join(tmp, 'typecheck.json'), JSON.stringify({ extends: join(ROOT, 'tsconfig.base.json'), include: ['addons/raporlar/**/*.ts'], compilerOptions: { noEmit: true } }))
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const [types, tests] = await Promise.all([
      node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json')),
      node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp, 'addons/raporlar'),
    ])
    expect(types.output).toBe('')
    expect(tests.ok, tests.output).toBe(true)
    expect(atlas('module:validate', 'raporlar', '--strict'), out.join('\n')).toBe(0)
    expect(JSON.parse(readFileSync(file('module.json'), 'utf8'))).toMatchObject({ dependencies: { required: { contacts: expect.any(String), servis: expect.any(String) } } })
  }, 120_000)

  it('liste iki modülün kayıtlarını birleştirir; carisi olmayan iş de görünür', async () => {
    const text = (await client.get('/raporlar/pages/isler')).text
    expect(text).toMatch(/Klima[\s\S]*Ayşe Yılmaz[\s\S]*2\.000,00[\s\S]*Kombi[\s\S]*Ayşe Yılmaz[\s\S]*Filtre/)
  })

  it('rapor gruplar ve toplar', async () => {
    const text = (await client.get('/raporlar/pages/cari-isleri')).text
    expect(text).toMatch(/Ayşe Yılmaz[\s\S]*2\.100,50[\s\S]*2\.000,00[\s\S]*Can Demir[\s\S]*Toplam[\s\S]*2\.100,50/)
  })

  it('tablolardan birini göremeyen kullanıcı sorgunun hiçbir satırını görmez', async () => {
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'rapor', permissions: ['raporlar.isler-page.read', 'servis.job.read'] }, companyId)
    await harness.dispatch('base.create-user.v1', { name: 'Kişi', email: 'rapor@acme.test', roleIds: [role.id], password: 'Dokum-Alan-Kisi-7' }, companyId)
    const viewer = harness.client()
    await viewer.login('rapor@acme.test', 'Dokum-Alan-Kisi-7')
    const page = await viewer.get('/raporlar/pages/isler')
    expect(page.status).toBe(200)
    for (const hidden of ['Klima', 'Ayşe Yılmaz']) expect(page.text).not.toContain(hidden)
    expect((await viewer.get('/raporlar/pages/cari-isleri')).status).toBe(403)
  })

  it('tasarım ekranı açılır, sonucu çizer, önizler ve yazar', async () => {
    const list = (await client.get('/_dev/builder/queries')).text
    for (const part of ['İşler ve carileri', '/_dev/builder/modules/raporlar/queries/isler', '/raporlar/pages/isler']) expect(list).toContain(part)
    expect((await client.get('/_dev/builder/modules/raporlar/queries/new')).text).toContain('axQueryDesigner')
    expect((await client.get('/_dev/builder/modules/raporlar/queries/isler')).status).toBe(200)
    expect((await client.get('/_dev/builder/modules/raporlar/queries/yok')).status).toBe(404)
    // Sayfa tasarımı birleşik kaynağı kaynak olarak sunar.
    expect((await client.get('/_dev/builder/modules/raporlar/pages/isler')).text).toContain('birlesik-sorgu')

    const drawn = await post('modules/raporlar/canvas', { payload: JSON.stringify(REPORT), view: 'plain' })
    expect(drawn.text).toContain('2.100,50')
    expect(drawn.text).not.toContain('data-pick')

    const payload = JSON.stringify(query('yeni', 'Yeni sorgu', 'servis.job', [{ ...LINK, required: true }], { type: 'chart', group: 'partner.name', measure: 'price' }))
    const fields = { kind: 'page', module: 'raporlar', mode: 'create', payload, backfill: '{}' }
    const preview = await post('preview', fields)
    expect(preview.status, preview.text).toBe(200)
    expect(existsSync(file('builder/pages/yeni.json'))).toBe(false)
    const applied = await post('apply', { ...fields, digest: (JSON.parse(preview.text) as { digest: string }).digest })
    expect(applied.status, applied.text).toBe(200)
    expect(JSON.parse(readFileSync(file('builder/pages/yeni.json'), 'utf8'))).toMatchObject({ joins: [{ links: [{ required: true }] }] })
    // Ekrandan yazılan modülün paketi hemen bağlanır; başka modül onu okuyabilir.
    expect(existsSync(join(tmp, 'node_modules/@atlas/addon-raporlar/module.json'))).toBe(true)
  }, 30_000)
})
