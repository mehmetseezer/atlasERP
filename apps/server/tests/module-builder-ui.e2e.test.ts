/**
 * Module builder arayüzü (/_dev/builder): modül ve kayıt türü tarayıcı isteğiyle üretilir, kurulur, veri
 * girilir; sonra kayda alan eklenir ve veritabanı güncellenir. Modül var/ altında geçici köke yazılır.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApplication } from '../start/kernel.ts'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = resolve(import.meta.dirname, '../../..')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const HOME = '/_dev/builder'

interface Preview {
  digest: string
  files: Array<{ action: string; path: string; conflicts: number; lines: Array<{ mark: string; text: string }> }>
  error?: { message: string }
}

describe('module builder arayüzü', () => {
  let tmp = ''
  let harness: HttpHarness
  let client: CookieClient
  const at = (path: string) => join(tmp, 'addons/servis', path)

  const send = async (action: string, form: Record<string, string>) => {
    const r = await client.post(`${HOME}/${action}`, form, { accept: 'application/json' })
    return { status: r.status, body: JSON.parse(r.text) as Preview & { redirect?: string } }
  }
  /** Önizler, önizlenen planı yazar. */
  const write = async (form: Record<string, string>) => {
    const { status, body } = await send('preview', form)
    expect(status, body.error?.message).toBe(200)
    const done = await send('apply', { ...form, digest: body.digest })
    expect(done.status, done.body.error?.message).toBe(200)
    return body
  }

  const DEFINITION = {
    version: 1,
    name: 'ticket',
    plural: 'tickets',
    label: 'Talep',
    pluralLabel: 'Talepler',
    fields: [
      { name: 'code', type: 'code', required: true, label: 'Kod' },
      { name: 'subject', type: 'text', required: true, label: 'Konu' },
    ],
  }

  beforeAll(async () => {
    mkdirSync(join(ROOT, 'var'), { recursive: true })
    tmp = mkdtempSync(join(ROOT, 'var', 'builder-ui-'))
    mkdirSync(join(tmp, 'addons'))
    harness = await startHttpApp({
      installModules: ['base'],
      env: { ATLAS_MODULE_BUILDER: 'true', ATLAS_ADDONS_PATH: `${join(tmp, 'addons')},${join(ROOT, 'addons')}` },
    })
    await harness.dispatch('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    await client.get('/')
  }, 60_000)

  afterAll(async () => {
    await harness?.close()
    if (tmp) rmSync(tmp, { recursive: true, force: true })
  })

  it('üretimde açılırsa uygulama başlamaz', () => {
    const env = { NODE_ENV: 'production', ATLAS_MODULE_BUILDER: 'true', ATLAS_DB_FILE: ':memory:' }
    expect(() => createApplication({ profile: 'console', env })).toThrow('ATLAS_MODULE_BUILDER')
  })

  it('oturumsuz istek yazamaz; menüde yalnızca yetkiliye görünür', async () => {
    const guest = harness.client()
    await guest.get('/')
    expect((await guest.get(HOME)).status).toBe(302)
    const r = await guest.post(`${HOME}/apply`, { kind: 'module', payload: '{"id":"gizli"}' })
    expect(r.status).toBe(302)
    expect(existsSync(join(tmp, 'addons/gizli'))).toBe(false)
    expect((await client.get('/')).text).toContain('Modül Oluşturucu')
  })

  it('modülü açar: önizleme yazmaz, eski özetle kaydetme reddedilir', async () => {
    expect((await client.get(HOME)).text).toContain('Satış')
    expect((await client.get(`${HOME}/new`)).status).toBe(200)
    const form = { kind: 'module', payload: JSON.stringify({ id: 'servis', name: 'Servis', iconShape: 'ring', iconColor: 'teal' }) }
    const { body } = await send('preview', form)
    expect(body.files.map((f) => f.path)).toContain('addons/servis/module.json')
    expect(existsSync(at('module.json'))).toBe(false)
    expect((await send('apply', { ...form, digest: 'eski' })).status).toBe(409)
    expect((await send('apply', { ...form, digest: body.digest })).body.redirect).toBe(`${HOME}/modules/servis?saved=1`)
    const icon = await client.get(`${HOME}/icons/ring-teal.svg`)
    expect(icon.headers.get('content-type')).toContain('image/svg+xml')
    expect(readFileSync(at('icon.svg'), 'utf8')).toBe(icon.text)
    expect((await client.get(`${HOME}/icons/ring-gold.svg`)).status).toBe(404)
    expect((await send('preview', form)).status).toBe(422)
    for (const id of ['../x', 'base', 'Servis'])
      expect((await send('preview', { kind: 'module', payload: JSON.stringify({ id }) })).status, id).toBe(422)
    expect((await client.get(`${HOME}/modules/base`)).status).toBe(404)
  })

  it('menüdeki her sayfa açılır; harita ve denetim seçilen modülü gösterir', async () => {
    for (const path of ['', '/programs', '/programs/new', '/programs/new?from=servis', '/modules', '/entities', '/flows', '/pages', '/map', '/check', '/guide'])
      expect((await client.get(`${HOME}${path}`)).status, path).toBe(200)
    expect((await client.get(`${HOME}/programs/new?from=yok`)).status).toBe(404)
    const map = (await client.get(`${HOME}/map?module=project`)).text
    expect(map).toContain('Cariler: Cari')
    expect(map).toContain('/modules/project/entities/task"')
    expect((await client.get(`${HOME}/check?module=sales`)).text).toContain('modülünde sorun bulunmadı')
    // Tanım dosyasındaki ad ekranda Türkçe görünür.
    const editor = (await client.get(`${HOME}/modules/project/entities/task`)).text
    expect(editor).toContain('Cariler: Cari')
    expect(editor).toMatch(/Finans: Fatura · yeni kayıt aç/)
  }, 30_000)

  it('programı tek önizlemeyle yazar; var olan kod ve hatalı tablo reddedilir', async () => {
    const table = (name: string, fields: object[]) => ({ version: 1, name, label: name, fields })
    const program = (id: string, entities: object[]) => ({ kind: 'program', payload: JSON.stringify({ module: { id, name: 'Deneme' }, entities, overview: true }) })
    const ad = { name: 'ad', type: 'text', required: true, label: 'Ad' }
    const link = { name: 'grupId', type: 'relation', target: 'grup', label: 'Grup' }
    const good = program('deneme', [table('kart', [ad, link]), table('grup', [ad])])
    // Plan kurulurken sunucu diğer istekleri yanıtlar.
    const order: string[] = []
    const [{ body }] = await Promise.all([
      send('preview', good).finally(() => order.push('önizleme')),
      client.get('/health').then(() => order.push('sağlık')),
    ])
    expect(order).toEqual(['sağlık', 'önizleme'])
    expect(body.files.map((f) => f.path)).toContain('addons/deneme/builder/pages/genel-bakis.json')
    expect(existsSync(join(tmp, 'addons/deneme'))).toBe(false)
    expect((await send('apply', { ...good, digest: body.digest })).body.redirect).toBe(`${HOME}/modules/deneme?saved=1`)
    expect((await send('preview', good)).body.error?.message).toContain('zaten var')
    const missing = await send('preview', program('baska', [table('kart', [ad, link])]))
    expect(missing.status).toBe(422)
    expect(missing.body.error?.message).toMatch(/^kart: /)
    rmSync(join(tmp, 'addons/deneme'), { recursive: true })
  }, 30_000)

  it('kayıt türü ve ayar üretir, kurar', async () => {
    const page = await client.get(`${HOME}/modules/servis/entities/new`)
    expect(page.text).toContain('axModuleBuilder')
    await write({ kind: 'entity', module: 'servis', mode: 'create', payload: JSON.stringify(DEFINITION) })
    await write({
      kind: 'settings',
      module: 'servis',
      mode: 'create',
      payload: JSON.stringify({ version: 1, fields: [{ name: 'autoClose', type: 'bool', label: 'Kendiliğinden kapat' }] }),
    })
    expect((await client.get(`${HOME}/modules/servis`)).text).toContain('/entities/new?from=ticket')
    const copy = await client.get(`${HOME}/modules/servis/entities/new?from=ticket`)
    expect(copy.status).toBe(200)
    expect(copy.text).toMatch(/copied(?:&quot;|"|&#34;):true/)
    expect((await client.get(`${HOME}/modules/servis/entities/new?from=yok`)).status).toBe(404)
    const bad = { ...DEFINITION, name: 'x', plural: 'xs', icon: 'ti ti-olmayan-simge' }
    const rejected = await send('preview', { kind: 'entity', module: 'servis', payload: JSON.stringify(bad) })
    expect(rejected.body.error?.message).toContain('simge setinde yok')

    expect((await client.get(`${HOME}/modules/servis`)).text).toContain('form="database-form"')
    expect((await client.post(`${HOME}/modules/servis/database`)).status).toBe(303)
    const after = (await client.get(`${HOME}/modules/servis`)).text
    // Düğmenin adı tanıtım turunun metninde de geçer; düğmenin kendisi aranır.
    expect(after).not.toContain('form="database-form"')
    expect(after).toContain('yeniden başlatın')
  })

  it('kayda alan, durum ve numara ekler; elle yazılan kural ve kayıtlı veri kalır', async () => {
    // Üretilmiş modülün verisi: çalışan süreç modülü henüz yüklemedi, tabloya doğrudan yazılır.
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(harness.dbFile)
    db.exec(
      "INSERT INTO servis_tickets (id, company_id, code, subject, created_at, updated_at) VALUES ('t1', 'c1', 'A', 'Eski', 'x', 'x'), ('t2', 'c1', 'B', 'Eski 2', 'x', 'x')"
    )
    const file = 'application/ticket.ts'
    const rule = '      // elle: konu boş olamaz'
    writeFileSync(at(file), readFileSync(at(file), 'utf8').replace('      const now = ctx', `${rule}\n      const now = ctx`))

    const editor = await client.get(`${HOME}/modules/servis/entities/ticket`)
    expect(editor.text).toContain('Mevcut kayıtlarda')
    for (const id of ['builder-team', 'builder-bulk-delete', 'builder-messages', 'field-permission', 'step-bulk']) expect(editor.text).toContain(`data-testid="${id}"`)
    expect(editor.text).toMatch(/entities(&quot;|&#x22;):\[\{\1name\1:\1ticket\1/)
    const next = {
      ...DEFINITION,
      fields: [
        ...DEFINITION.fields,
        { name: 'no', type: 'number', label: 'Talep no', pattern: 'TL-{YYYY}-{SEQ:5}' },
        { name: 'priority', type: 'select', required: true, label: 'Öncelik', options: [{ value: 'low', label: 'Düşük' }, { value: 'high', label: 'Yüksek' }] },
      ],
      states: [{ id: 'open', label: 'Açık' }, { id: 'closed', label: 'Kapalı' }],
      transitions: [{ id: 'close', label: 'Kapat', from: ['open'], to: 'closed' }],
    }
    const form = { kind: 'entity', module: 'servis', mode: 'update', payload: JSON.stringify(next) }
    const missing = await send('preview', form)
    expect(missing.status).toBe(422)
    expect(missing.body.error?.message).toContain('mevcut kayıtlara yazılacak değeri verin')
    const written = await write({ ...form, backfill: '{"priority":"low"}' })
    expect(written.files.find((f) => f.path.endsWith(file))!.lines.some((l) => l.mark === '+')).toBe(true)
    expect(readFileSync(at(file), 'utf8')).toContain(rule)

    expect((await client.get(`${HOME}/modules/servis`)).text).toContain('Veritabanını güncelle')
    expect((await client.post(`${HOME}/modules/servis/database`)).status).toBe(303)
    expect(db.prepare('SELECT subject, priority, status, no FROM servis_tickets ORDER BY id').all()).toMatchObject([
      { subject: 'Eski', priority: 'low', status: 'open', no: '' },
      { subject: 'Eski 2', priority: 'low', status: 'open', no: '' },
    ])
    db.close()
  })

  it('güncellenen kod tip denetiminden ve birim testlerinden geçer', () => {
    const tsconfig = join(tmp, 'typecheck.json')
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: join(ROOT, 'tsconfig.base.json'),
        include: ['addons/**/*.ts'],
        compilerOptions: { noEmit: true },
      })
    )
    const node = (...args: string[]) => {
      const r = spawnSync(process.execPath, args, { cwd: tmp, encoding: 'utf8' })
      return { ok: r.status === 0, output: r.stdout + r.stderr }
    }
    const tsc = node(join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', tsconfig)
    expect(tsc.output).toBe('')
    writeFileSync(join(tmp, 'vitest.config.mjs'), 'export default {}\n')
    const vitest = node(join(ROOT, 'node_modules/vitest/vitest.mjs'), 'run', '--root', tmp)
    expect(vitest.ok, vitest.output).toBe(true)
  }, 120_000)

  it('yeniden başlatınca kayıt ekranı çalışır, yeni kayıt numara alır', async () => {
    const again = await startHttpApp({
      installModules: ['base', 'servis'],
      env: { ATLAS_ADDONS_PATH: `${join(tmp, 'addons')},${join(ROOT, 'addons')}` },
    })
    try {
      await again.dispatch('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
      })
      const user = again.client()
      await user.login(ADMIN.email, ADMIN.password)
      expect((await user.get('/servis/tickets/new')).text).toContain('Öncelik')
      const created = await user.post('/servis/tickets', { code: 'c-1', subject: 'Yazıcı', priority: 'high' })
      expect(created.status, created.text).toBe(303)
      const record = await user.get(created.headers.get('location')!)
      expect(record.text).toContain(`TL-${new Date().getFullYear()}-00001`)
      expect(record.text).toContain('Kapat')
      // Builder kapalıyken adresi yoktur.
      expect((await user.get(HOME)).status).toBe(404)
    } finally {
      await again.close()
    }
  }, 60_000)
})
