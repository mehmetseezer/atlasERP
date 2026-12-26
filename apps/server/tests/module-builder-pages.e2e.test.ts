/**
 * Module builder · sayfa tasarımı: üretilen sayfa kendi modülünün ve carinin kayıtlarını izinlere göre gösterir,
 * tasarım tuvali aynı görünümü çizer. Modüller var/ altındaki geçici köke kopyalanır ve gerçek uygulamada çalışır.
 */
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
    { name: 'kind', type: 'select', required: true, label: 'Tür', options: [{ value: 'repair', label: 'Onarım' }, { value: 'care', label: 'Bakım' }] },
    { name: 'dueOn', type: 'date', label: 'Termin' },
    { name: 'price', type: 'money', label: 'Bedel' },
  ],
}
const PAGE = {
  version: 1,
  id: 'overview',
  title: 'Servis özeti',
  blocks: [
    {
      type: 'section',
      title: 'Sayılar',
      columns: 3,
      blocks: [
        { type: 'form-field', source: 'job', field: 'kind' },
        { type: 'stat-card', source: 'job', title: 'Geciken iş', where: [{ field: 'dueOn', is: 'past' }] },
        { type: 'stat-card', source: 'contacts.partner', title: 'Cari sayısı' },
      ],
    },
    { type: 'data-table', source: 'job', columns: ['subject', 'partnerId', 'price'], sort: '-price', limit: 2 },
    { type: 'chart', source: 'job', group: 'kind', measure: 'price' },
    { type: 'static', name: 'not', style: { padding: 'medium' }, css: 'color: red;', js: 'el.dataset.hazir = "1"', block: 'alert', props: { variant: 'info', message: 'Fiyatlara vergi dahil değildir.' } },
  ],
}

describe('module builder · sayfa tasarımı', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  let companyId = ''
  const out: string[] = []
  const atlas = (...argv: string[]) => run(argv, { cwd: tmp, out: (l) => out.push(l), err: (l) => out.push(l) })
  const from = (command: string, module: string, definition: unknown, ...more: string[]) => {
    const path = join(tmp, 'definition.json')
    writeFileSync(path, JSON.stringify(definition))
    return atlas(command, module, '--from', path, ...more)
  }
  const file = (path: string) => join(tmp, 'addons/servis', path)
  // Eşzamansız: test süreci bekletilirse açık HTTP bağlantısı bu arada kapanır ve sıradaki istek düşer.
  const node = (...args: string[]) =>
    new Promise<{ ok: boolean; output: string }>((done) => {
      execFile(process.execPath, args, { cwd: tmp }, (error, stdout, stderr) => done({ ok: !error, output: stdout + stderr }))
    })
  const post = (path: string, fields: Record<string, string>) => client.post(`/_dev/builder/${path}`, fields)
  const canvas = (page: unknown) => post('modules/servis/canvas', { payload: JSON.stringify(page) })

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-pages-'))
    for (const id of ['base', 'contacts'])
      cpSync(join(ROOT, 'addons', id), join(tmp, 'addons', id), { recursive: true, filter: (src) => !src.includes('node_modules') })
    expect(atlas('module:new', 'servis', '--name', 'Servis'), out.at(-1)).toBe(0)
    expect(from('make:entity', 'servis', JOB), out.at(-1)).toBe(0)
    expect(from('make:page', 'servis', PAGE), out.at(-1)).toBe(0)
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'servis'],
      env: { ATLAS_ADDONS_PATH: join(tmp, 'addons'), ATLAS_MODULE_BUILDER: 'true' },
    })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    const partner = await harness.dispatch<{ id: string }>('contacts.create-partner.v1', { kind: 'person', name: 'Ayşe Yılmaz', countryCode: 'DE', roles: ['customer'] }, companyId)
    const job = (input: object) => harness.dispatch('servis.create-job.v1', input, companyId)
    await job({ subject: 'Kombi', partnerId: partner.id, kind: 'repair', dueOn: '2020-01-10', price: '100.50' })
    await job({ subject: 'Klima', partnerId: partner.id, kind: 'repair', dueOn: '2099-01-10', price: '2000' })
    await job({ subject: 'Filtre', kind: 'care', dueOn: '2020-05-10', price: '40' })
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 120_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretilen kod tip denetiminden, birim testlerinden ve modül denetiminden geçer', async () => {
    writeFileSync(join(tmp, 'typecheck.json'), JSON.stringify({ extends: join(ROOT, 'tsconfig.base.json'), include: ['addons/servis/**/*.ts'], compilerOptions: { noEmit: true } }))
    expect((await node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json'))).output).toBe('')
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = await node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp, 'addons/servis')
    expect(vitest.ok, vitest.output).toBe(true)
    expect(atlas('module:validate', 'servis', '--strict'), out.join('\n')).toBe(0)
    // Başka modülün sözleşmesi yalnızca bağdaştırıcıdan okunur; bağımlılık bildirilir.
    expect(readFileSync(file('infrastructure/adapters/overview-page.ts'), 'utf8')).toContain("from '@atlas/addon-contacts/contracts'")
    expect(readFileSync(file('presentation/http/pages/overview.page.ts'), 'utf8')).not.toContain('addon-contacts')
    expect(JSON.parse(readFileSync(file('module.json'), 'utf8'))).toMatchObject({ dependencies: { required: { contacts: expect.any(String) } }, permissions: expect.arrayContaining(['servis.overview-page.read']) })
  }, 120_000)

  it('sayfa sayar, sıralar, etiketler; süzgeç aynı kaynağın bloklarını süzer', async () => {
    const text = (await client.get('/servis/pages/overview')).text
    expect(text).toMatch(/Geciken iş[\s\S]*?ax-kpi__value">\s*2\s/)
    expect(text).toMatch(/Klima[\s\S]*Ayşe Yılmaz[\s\S]*2\.000,00[\s\S]*Kombi/)
    expect(text).not.toContain('Filtre')
    expect(text).toContain('Tümü (3)')
    expect(text).toContain('Fiyatlara vergi dahil değildir.')
    const care = (await client.get('/servis/pages/overview?f_job_kind=care')).text
    expect(care).toMatch(/Geciken iş[\s\S]*?ax-kpi__value">\s*1\s/)
    expect(care).toContain('Filtre')
    expect(care).not.toContain('Klima')
    expect((await client.get('/servis/workspace')).text).toContain('/servis/pages/overview')
  })

  it('kaynağı görme izni olmayan kullanıcıda blok gizlenir; sayfa izni ayrıca aranır', async () => {
    const user = async (email: string, permissions: string[]) => {
      const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: email, permissions }, companyId)
      await harness.dispatch('base.create-user.v1', { name: 'Kişi', email, roleIds: [role.id], password: 'Dokum-Alan-Kisi-7' }, companyId)
      const c = harness.client()
      await c.login(email, 'Dokum-Alan-Kisi-7')
      return c
    }
    const viewer = await user('sayfa@acme.test', ['servis.overview-page.read', 'contacts.partner.read'])
    const text = (await viewer.get('/servis/pages/overview')).text
    expect(text).toContain('Cari sayısı')
    for (const hidden of ['Geciken iş', 'Klima', 'ax-chart']) expect(text).not.toContain(hidden)
    const other = await user('is@acme.test', ['servis.job.read'])
    expect((await other.get('/servis/pages/overview')).status).toBe(403)
  })

  it('tuval gerçek veriyi seçilebilir bloklarla çizer; geçersiz ağaç nedeniyle reddedilir', async () => {
    const drawn = await canvas(PAGE)
    expect(drawn.status).toBe(200)
    for (const part of ['<turbo-frame id="page-canvas">', 'data-list="0."', 'data-path="0.1"', 'Klima']) expect(drawn.text).toContain(part)
    expect(drawn.text).not.toContain('Örnek veri')
    const bad = async (block: object) => {
      const r = await canvas({ ...PAGE, blocks: [block] })
      expect(r.status).toBe(422)
      return r.text
    }
    expect(await bad({ type: 'data-table', source: 'job', columns: ['yok'] })).toContain('"yok" burada kullanılamaz')
    expect(await bad({ type: 'stat-card', source: 'finance.invoice' })).toContain('okunamaz')
    expect(await bad({ type: 'stat-card', source: 'job', measure: 'subject' })).toContain('burada kullanılamaz')
    expect(await bad({ type: 'static', block: 'button', props: { text: 'x', href: 'javascript:alert(1)' } })).toContain('adres')
    expect(await bad({ type: 'static', block: 'modal', props: {} })).toContain('kullanılamaz')
    const deep = (n: number): object => ({ type: 'section', blocks: n ? [deep(n - 1)] : [] })
    expect(await bad(deep(4))).toContain('iç içe')
  })

  it('zengin öğeler tuvalde ve üretilen sayfada çizilir', async () => {
    const blocks = [
      { type: 'section', look: 'tabs', title: 'Durum', blocks: [{ type: 'section', title: 'Pano sekmesi', blocks: [{ type: 'board', source: 'job', group: 'kind', main: 'subject', detail: 'partnerId', measure: 'price' }] }, { type: 'calendar', source: 'job', title: 'Terminler', date: 'dueOn', main: 'subject' }] },
      { type: 'section', look: 'accordion', title: 'Kapalı bölüm', closed: true, blocks: [{ type: 'records', source: 'job', look: 'timeline', main: 'subject', badge: 'kind', date: 'dueOn', sort: '-dueOn' }] },
      { type: 'section', look: 'card', title: 'Oranlar', columns: 3, blocks: [
        { type: 'progress', source: 'job', title: 'Bakım payı', where: [{ field: 'kind', is: 'in', values: ['care'] }] },
        { type: 'chart', source: 'job', group: 'kind', look: 'donut' },
        { type: 'chart', source: 'job', group: 'dueOn', look: 'line', period: 'year' },
        { type: 'stat-card', source: 'job', title: 'Ortalama bedel', measure: 'price', calc: 'avg', where: [{ field: 'price', is: 'gte', values: ['100'] }] },
      ] },
      { type: 'static', block: 'heading', props: { text: '<b>Not</b>', level: 'page' } },
      { type: 'static', block: 'tag', props: { text: '<i>künye</i>' } },
      { type: 'static', block: 'text-list', props: { items: 'Telefon: 0212\nAdres: İzmir', look: 'pairs' } },
      { type: 'static', block: 'shortcuts', props: { items: 'Cariler | /contacts/partners', look: 'tiles' } },
      { type: 'static', block: 'progress-bar', props: { label: 'Kurulum', value: '40', showValue: true } },
      { type: 'static', block: 'image', props: { src: '/favicon.svg', alt: 'Atlas' } },
    ]
    const rich = { version: 1, id: 'rich', title: 'Zengin', blocks }
    const drawn = await canvas(rich)
    expect(drawn.status, drawn.text).toBe(200)
    for (const part of ['Pano sekmesi', 'ax-pboard__card', 'ax-month', 'ax-records--timeline', '%33', 'data-type="donut"', 'data-type="line"', '1.050,25', '&lt;b&gt;Not', '&lt;i&gt;künye', '<dt>Telefon</dt>', 'href="/contacts/partners"', '%40', 'src="/favicon.svg"']) expect(drawn.text).toContain(part)
    const bad = async (block: object) => (await canvas({ ...rich, blocks: [block] })).text
    expect(await bad({ type: 'static', block: 'shortcuts', props: { items: 'Kötü | javascript:alert(1)' } })).toContain('biçiminde olmalı')
    expect(await bad({ type: 'static', block: 'image', props: { src: 'https://ornek.com/a.png' } })).toContain('bu sunucudan')
    expect(await bad({ type: 'chart', source: 'job', group: 'kind', look: 'line' })).toContain('tarih alanıyla')
    expect(await bad({ type: 'progress', source: 'job' })).toContain('koşul ekleyin')
    // Üretilen sayfa aynı görünümü sekme ve açılır bölümle çizer.
    const harnessView = await client.get('/_dev/builder/modules/servis/pages/new')
    for (const part of ['Kayıt kartları', 'Halka grafik', 'Metin ve görsel']) expect(harnessView.text).toContain(part)
    expect(from('make:page', 'servis', rich), out.at(-1)).toBe(0)
    expect((await node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json'))).output).toBe('')
  }, 60_000)

  it('öğenin CSS ve JS dosyası yalnızca oturum açana verilir; kod silinince dosya da silinir', async () => {
    const text = (await client.get('/servis/pages/overview')).text
    expect(text).toContain('data-page="servis.overview"')
    expect(text).toMatch(/ax-st-padding-medium"[\s\S]*?data-el="not"/)
    const css = /href="(\/addon-assets\/servis\/pages\/overview\.css\?v=\w+)"/.exec(text)![1]!
    const js = /data-page-script="([^"]+)"/.exec(text)![1]!
    expect((await client.get(css)).text).toContain('@scope ([data-page="servis.overview"] [data-el="not"])')
    const script = await client.get(js)
    expect(script.text).toContain('el.dataset.hazir')
    expect(script.headers.get('content-type')).toContain('javascript')
    expect((await harness.client().get(js)).status).toBe(404)
    for (const path of ['/addon-assets/servis/pages/yok.css', '/addon-assets/servis/pages/..%2F..%2Fmodule.json']) expect((await client.get(path)).status).toBe(404)
    // Tuval CSS'i gösterir, betiği çalıştırmaz.
    const drawn = (await canvas(PAGE)).text
    expect(drawn).toContain('<style>@scope')
    expect(drawn).not.toContain('hazir')
    const bad = async (block: object) => (await canvas({ ...PAGE, blocks: [{ type: 'static', block: 'divider', props: {}, ...block }] })).text
    expect(await bad({ css: 'color: red' })).toContain('ad verin')
    expect(await bad({ name: 'x', js: 'const' })).toContain('yazım hatası')
    expect(await bad({ style: { padding: 'dev' } })).toContain('style.padding')
    const page = { version: 1, id: 'coded', title: 'Kodlu', blocks: [{ type: 'static', block: 'divider', props: {} }] }
    const code = file('resources/pages/coded.js')
    expect(from('make:page', 'servis', page), out.at(-1)).toBe(0)
    expect(from('make:page', 'servis', { ...page, blocks: [{ ...page.blocks[0], name: 'cizgi', js: 'el.hidden = true' }] }, '--update'), out.at(-1)).toBe(0)
    expect(existsSync(code)).toBe(true)
    expect(from('make:page', 'servis', page, '--update'), out.at(-1)).toBe(0)
    expect(existsSync(code)).toBe(false)
  }, 60_000)

  it('tasarım ekranı kaydeder: önizleme, yazma ve elle yazılan kodun korunması', async () => {
    const screen = await client.get('/_dev/builder/modules/servis/pages/overview')
    expect(screen.text).toContain('axPageBuilder')
    expect((await client.get('/_dev/builder/modules/servis/pages/yok')).status).toBe(404)
    const screenFile = file('presentation/http/pages/overview.page.ts')
    writeFileSync(screenFile, `${readFileSync(screenFile, 'utf8')}\nexport const ELLE = 1\n`)
    const payload = JSON.stringify({ ...PAGE, title: 'Servis panosu', blocks: PAGE.blocks.slice(1) })
    const fields = { kind: 'page', module: 'servis', mode: 'update', payload }
    const preview = JSON.parse((await post('preview', fields)).text) as { digest: string; files: Array<{ path: string; conflicts: number }> }
    expect(preview.files.every((f) => !f.conflicts)).toBe(true)
    expect((await post('apply', { ...fields, digest: preview.digest })).status).toBe(200)
    const code = readFileSync(screenFile, 'utf8')
    expect(code).toContain('ELLE = 1')
    expect(code).toContain('Servis panosu')
    expect(code).not.toContain('Cari sayısı')
    expect(readFileSync(file('registration/navigation.ts'), 'utf8')).toContain('Servis panosu')
    expect((await client.get('/_dev/builder/modules/servis')).text).toContain('Servis panosu')
    // Henüz yüklenmemiş kayıt türü tuvalde örnek veriyle görünür.
    expect(from('make:entity', 'servis', { ...JOB, name: 'visit', label: 'Ziyaret', pluralLabel: 'Ziyaretler' }), out.at(-1)).toBe(0)
    expect((await canvas({ ...PAGE, blocks: [{ type: 'stat-card', source: 'visit' }] })).text).toContain('Örnek veri: Ziyaretler')
    // Kaynaksız sayfa da üretilir.
    expect(from('make:page', 'servis', { version: 1, id: 'notes', title: 'Notlar', blocks: [] }), out.at(-1)).toBe(0)
    expect(existsSync(file('builder/pages/notes.json'))).toBe(true)
    expect(from('make:page', 'servis', { version: 1, id: 'yeni', title: 'Yok', blocks: [] }, '--update')).toBe(2)
    expect((await node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', join(tmp, 'typecheck.json'))).output).toBe('')
  }, 60_000)
})
