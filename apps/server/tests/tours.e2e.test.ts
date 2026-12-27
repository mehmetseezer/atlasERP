/** Sayfa tanıtım turu (ADR-0062): yerleşimin verisi, ana sayfada bir kez başlaması ve modüllerin metinleri. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readTours } from '@atlas/sdk'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const OTHER = { name: 'Selin Satış', email: 'selin@acme.test', password: 'Satisci-Parola-1' }
const HOME = '/_dev/builder'

interface Tour {
  page: string
  title: string
  text: string
  steps: Array<{ target: string }>
  module: { name: string } | null
  auto: boolean
}

/** Depodaki bütün modüller, bağımlılık sırasıyla */
function allModules(): string[] {
  const order: string[] = []
  const visit = (id: string) => {
    if (order.includes(id)) return
    const { dependencies } = JSON.parse(readFileSync(join(ROOT, 'addons', id, 'module.json'), 'utf8')) as { dependencies: { required: Record<string, string> } }
    Object.keys(dependencies.required).forEach(visit)
    order.push(id)
  }
  for (const d of readdirSync(join(ROOT, 'addons'), { withFileTypes: true })) if (d.isDirectory()) visit(d.name)
  return order
}

describe('sayfa tanıtım turu', () => {
  let tmp = ''
  let harness: HttpHarness
  let admin: CookieClient

  const parse = (html: string) => JSON.parse(/<script id="atlas-tour" type="application\/json">(.*?)<\/script>/s.exec(html)?.[1] ?? 'null') as Tour | null
  const tour = async (path: string, client = admin) => parse((await client.get(path)).text)

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'tours-'))
    mkdirSync(join(tmp, 'addons'))
    harness = await startHttpApp({
      installModules: allModules(),
      env: { ATLAS_MODULE_BUILDER: 'true', ATLAS_ADDONS_PATH: `${join(tmp, 'addons')},${join(ROOT, 'addons')}` },
    })
    const { companyId } = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', ...ADMIN },
    })
    await harness.dispatch('base.create-user.v1', OTHER, companyId)
    admin = harness.client()
    await admin.login(ADMIN.email, ADMIN.password)
    await admin.get('/')
  }, 180_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('modül metinleri var olan sayfaları anlatır; menüdeki her sayfanın metni vardır', async () => {
    const routes = await harness.moduleRoutes()
    const pages = new Set(routes.filter((r) => r.method === 'GET').map((r) => r.name))
    const router = new Set((await harness.routerRoutes()).map((r) => r.name))
    const unknown: string[] = []
    const told = new Set<string>()
    for (const id of readdirSync(join(ROOT, 'addons'))) {
      const file = join(ROOT, 'addons', id, 'resources/tours.json')
      if (!existsSync(file)) continue
      for (const name of Object.keys(readTours(JSON.parse(readFileSync(file, 'utf8'))).pages)) {
        told.add(`${id}.${name}`)
        if (!pages.has(`${id}.${name}`)) unknown.push(`${id}.${name}`)
      }
    }
    for (const file of ['platform', 'builder'])
      for (const name of Object.keys(readTours(JSON.parse(readFileSync(join(ROOT, `apps/server/resources/tours/${file}.json`), 'utf8'))).pages)) if (!router.has(name)) unknown.push(name)
    expect(unknown).toEqual([])
    const menu = JSON.parse(/<script id="atlas-menus" type="application\/json">(.*?)<\/script>/s.exec((await admin.get('/')).text)![1]!) as Array<{ route: string; module: string }>
    const byPath = new Map(routes.filter((r) => r.method === 'GET').map((r) => [r.path, r.name]))
    // Çalışma alanı ortak metinle anlatılır; `go.*` başka modülün sayfasına yönlendirir, `example` örnek modüldür.
    const missing = [...new Set(menu.map((m) => byPath.get(m.route)))].filter((n): n is string => !!n && !told.has(n) && !/^example\.|\.go\.|\.workspace/.test(n))
    expect(missing).toEqual([])
  })

  it('oturumsuz sayfada tur yoktur', async () => {
    expect(await tour('/', harness.client())).toBeNull()
    expect((await harness.client().post('/tours/seen', {})).status).not.toBe(204)
  })

  it('yalnızca ana sayfada ve kullanıcı başına bir kez kendiliğinden başlar', async () => {
    expect(await tour('/')).toMatchObject({ page: 'home', auto: true, steps: expect.arrayContaining([expect.objectContaining({ target: 'help' })]) as unknown })
    for (const path of ['/crm/leads', '/crm/workspace', '/crm/sources/new', HOME]) expect((await tour(path))!.auto, path).toBe(false)
    expect((await admin.post('/tours/seen', {})).status).toBe(204)
    expect((await admin.post('/tours/seen', {})).status).toBe(204)
    expect((await tour('/'))!.auto).toBe(false)
    const other = harness.client()
    await other.login(OTHER.email, OTHER.password)
    expect((await tour('/', other))!.auto).toBe(true)
  })

  it('sayfanın metnini verir; modül yalnızca başlangıç sayfasında tanıtılır', async () => {
    expect(await tour('/crm/leads')).toMatchObject({ page: 'crm.leads.index', title: 'Adaylar', module: null })
    expect(await tour('/crm/workspace')).toMatchObject({ page: 'crm.workspace.index', title: 'Çalışma alanı', module: { name: 'Müşteri ilişkileri' } })
    expect(await tour('/crm/sources/new')).toMatchObject({ text: expect.stringContaining('Yıldızlı alanlar') as string })
  })

  describe('Modül Oluşturucu', () => {
    const send = async (action: string, form: Record<string, string>) => {
      const r = await admin.post(`${HOME}/${action}`, form, { accept: 'application/json' })
      return { status: r.status, body: JSON.parse(r.text) as { digest: string; files: Array<{ action: string; path: string }>; error?: { message: string } } }
    }
    const write = async (form: Record<string, string>) => {
      const { status, body } = await send('preview', form)
      expect(status, body.error?.message).toBe(200)
      expect((await send('apply', { ...form, digest: body.digest })).status).toBe(200)
      return body.files
    }
    const file = () => JSON.parse(readFileSync(join(tmp, 'addons/servis/resources/tours.json'), 'utf8')) as unknown

    it('kendi sayfaları da turludur', async () => {
      expect(await tour(HOME)).toMatchObject({ page: 'dev.builder', module: { name: 'Modül Oluşturucu' } })
      expect((await tour(`${HOME}/modules/crm/pages/new`))!.steps.map((s) => s.target)).toContain('mark:page-palette')
    })

    it('yeni modülün açıklaması turunun ilk metnidir; düzenleyici yalnızca tur ve dil dosyasını değiştirir', async () => {
      await write({ kind: 'module', payload: JSON.stringify({ id: 'servis', name: 'Servis', description: 'Cihaz servis kayıtları.' }) })
      expect(file()).toEqual({ module: 'Cihaz servis kayıtları.', pages: {} })
      const tours = { module: 'Servis işleri.', pages: { 'tickets.index': { text: 'Talepler.', steps: [{ target: 'new', title: 'Talep açın', text: 'Buradan.' }] } } }
      const files = await write({ kind: 'tours', module: 'servis', mode: 'update', payload: JSON.stringify(tours) })
      expect(files.map((f) => [f.action, f.path])).toEqual([
        ['edit', 'addons/servis/resources/tours.json'],
        ['edit', 'addons/servis/i18n/en.json'],
      ])
      expect(file()).toEqual(tours)
      const bad = await send('preview', { kind: 'tours', module: 'servis', payload: JSON.stringify({ pages: { a: { steps: [{ target: '#x', title: 'a', text: 'b' }] } } }) })
      expect([bad.status, bad.body.error?.message]).toEqual([422, expect.stringContaining('gösterilecek yer')])
    })

    it('düzenleyici modülün sayfalarını, alanlarını ve yazılmış metinleri açar', async () => {
      const { text } = await admin.get(`${HOME}/modules/crm/tours`)
      const state = /data-state="([^"]+)"/.exec(text)![1]!.replace(/&quot;/g, '"').replace(/&#34;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')
      const design = JSON.parse(state) as { pages: Array<{ name: string; label: string }>; fields: Record<string, Array<{ value: string }>>; tours: { pages: Record<string, unknown> } }
      expect(design.pages.map((p) => p.name)).toEqual(expect.arrayContaining(['leads.index', 'leads.new', 'leads.show', 'pages.overview']))
      expect(design.fields.leads!.map((f) => f.value)).toContain('field:companyName')
      expect(design.tours.pages['leads.index']).toBeDefined()
      expect((await admin.get(`${HOME}/modules/base/tours`)).status).toBe(404)
    })
  })
})
