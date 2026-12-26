import { statSync, writeFileSync } from 'node:fs'
import Database from 'better-sqlite3'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ConflictError, ValidationError } from '@atlas/kernel'
import { ModuleRuntimeError } from '../src/index.ts'
import { createWorkspace, manifestFor } from './fixtures.ts'

const v = '^1.0.0'

/** Sıra kaydı için global dizi: fixture modülleri buraya yazar. */
declare global {
  var __atlasLog: string[]
}

const tracing = (id: string, extra = '') => `
export default {
  register(ctx) { globalThis.__atlasLog.push('register:${id}'); ${extra} },
  boot() { globalThis.__atlasLog.push('boot:${id}') },
  shutdown() { globalThis.__atlasLog.push('shutdown:${id}') },
}`

describe('ModuleRuntime', () => {
  let ws: Awaited<ReturnType<typeof createWorkspace>>
  beforeEach(async () => {
    ws = await createWorkspace()
    globalThis.__atlasLog = []
  })
  afterEach(async () => ws.cleanup())

  it('yalnızca ENABLED modülleri topolojik sırayla register → boot eder; kapanış ters sıradadır', async () => {
    ws.addModule({ id: 'base', code: tracing('base') })
    ws.addModule({ id: 'product', manifest: manifestFor('product', { dependencies: { required: { base: v } } }), code: tracing('product') })
    ws.addModule({ id: 'contacts', manifest: manifestFor('contacts', { dependencies: { required: { base: v } } }), code: tracing('contacts') })
    ws.addModule({ id: 'draft', code: tracing('draft') }) // kurulu değil
    await ws.installAndEnable('base', 'contacts', 'product')

    const { runtime } = ws.createRuntime()
    await runtime.start()
    expect(runtime.order).toEqual(['base', 'contacts', 'product'])
    expect(globalThis.__atlasLog).toEqual([
      'register:base',
      'register:contacts',
      'register:product',
      'boot:base',
      'boot:contacts',
      'boot:product',
    ])
    expect(runtime.status().find((s) => s.id === 'draft')).toMatchObject({ state: 'VALIDATED', installState: 'NOT_INSTALLED' })
    expect(runtime.health()).toBe('ok')

    globalThis.__atlasLog = []
    await runtime.stop()
    expect(globalThis.__atlasLog).toEqual(['shutdown:product', 'shutdown:contacts', 'shutdown:base'])
    expect(runtime.status().filter((s) => s.state === 'STOPPED').map((s) => s.id)).toEqual(['base', 'contacts', 'product'])
  })

  it('opsiyonel modülün register hatası: kayıtları geri alınır, required bağımlıları FAILED, uygulama degraded açılır', async () => {
    ws.addModule({ id: 'base', code: tracing('base') })
    ws.addModule({
      id: 'stock',
      manifest: manifestFor('stock', { dependencies: { required: { base: v } }, permissions: ['stock.move.read'] }),
      code: `export default { register(ctx) { ctx.permissions.define('stock.move.read'); throw new Error('stock kurulamadı') } }`,
    })
    ws.addModule({ id: 'mrp', manifest: manifestFor('mrp', { dependencies: { required: { stock: v } } }), code: tracing('mrp') })
    ws.addModule({ id: 'sales', manifest: manifestFor('sales', { dependencies: { required: { base: v }, optional: { stock: v } } }), code: tracing('sales') })
    await ws.installAndEnable('base', 'stock', 'mrp', 'sales')

    const { runtime, permissions } = ws.createRuntime({ requiredModules: ['base'] })
    await runtime.start()
    const status = Object.fromEntries(runtime.status().map((s) => [s.id, s]))
    expect(status.base!.state).toBe('READY')
    expect(status.sales!.state).toBe('READY') // optional bağımlılık yokluğunda çalışır
    expect(status.stock).toMatchObject({ state: 'FAILED', failure: { phase: 'registration', reason: 'stock kurulamadı' } })
    expect(status.mrp).toMatchObject({ state: 'FAILED', failure: { reason: 'required bağımlılık kayıt olamadı: stock' } })
    expect(permissions.has('stock.move.read')).toBe(false)
    expect(runtime.health()).toBe('degraded')
    await runtime.stop()
  })

  it('zorunlu modül başarısızsa runtime READY olmaz', async () => {
    ws.addModule({ id: 'base', code: `export default { register() {}, boot() { throw new Error('kimlik deposu yok') } }` })
    await ws.installAndEnable('base')
    const { runtime } = ws.createRuntime({ requiredModules: ['base'] })
    await expect(runtime.start()).rejects.toThrow(ModuleRuntimeError)
    await expect(ws.createRuntime({ requiredModules: ['base'] }).runtime.start()).rejects.toThrow(/boot aşamasında başarısız: kimlik deposu yok/)
  })

  it('manifest’te bildirilmemiş izin ve izin bildirmeyen handler reddedilir (deny-by-default)', async () => {
    ws.addModule({
      id: 'alpha',
      manifest: manifestFor('alpha', { permissions: ['alpha.item.read'] }),
      code: `export default { register(ctx) {
        ctx.queries.register({ query: { kind: 'query', name: 'alpha.items.v1' }, access: { permission: 'alpha.item.delete' }, handle: () => [] })
      } }`,
    })
    ws.addModule({
      id: 'beta',
      code: `export default { register(ctx) {
        ctx.commands.register({ command: { kind: 'command', name: 'beta.do.v1' }, handle: () => 1 })
      } }`,
    })
    ws.addModule({ id: 'gamma', code: `export default { notAModule: true }` })
    await ws.installAndEnable('alpha', 'beta', 'gamma')
    const { runtime, bus } = ws.createRuntime()
    await runtime.start()
    const failures = Object.fromEntries(runtime.status().map((s) => [s.id, s.failure?.reason]))
    expect(failures.alpha).toMatch(/bildirilmemiş bir izin kullanıyor: alpha.item.delete/)
    expect(failures.beta).toMatch(/permission bildirmeli veya açıkça public/)
    expect(failures.gamma).toMatch(/ModuleDefinition değil/)
    expect(bus.handlers()).toEqual([])
  })

  it('geçersiz manifest ve başka modülün tablosuna dokunan migration validation’da FAILED olur', async () => {
    ws.addModule({ id: 'broken', rawManifest: '{ "id": "broken", ' })
    ws.addModule({ id: 'wrongid', manifest: manifestFor('other') })
    ws.addModule({
      id: 'sneaky',
      manifest: manifestFor('sneaky', { capabilities: ['migrations'] }),
      migrations: { '0001_init.sql': 'CREATE TABLE sneaky_items (id TEXT PRIMARY KEY);\nDROP TABLE base_users;' },
    })
    const { runtime } = ws.createRuntime()
    await runtime.start()
    const status = Object.fromEntries(runtime.status().map((s) => [s.id, s]))
    expect(status.broken).toMatchObject({ state: 'FAILED', failure: { phase: 'discovery' } })
    expect(status.wrongid!.failure?.reason).toMatch(/id: klasör adıyla aynı olmalı/)
    expect(status.sneaky!.failure?.reason).toMatch(/başka modülün tablosuna dokunuyor: base_users/)
    await expect(runtime.install('sneaky')).rejects.toBeInstanceOf(ValidationError)
  })

  it('setEnabled bağımlılıkları da açar, bağlı modülleri de kapatır; core güvenli modül kapatılamaz', async () => {
    ws.addModule({ id: 'base', manifest: manifestFor('base', { trust: 'core' }), code: tracing('base') })
    ws.addModule({ id: 'stock', manifest: manifestFor('stock', { dependencies: { required: { base: v } } }), code: tracing('stock') })
    ws.addModule({ id: 'mrp', manifest: manifestFor('mrp', { dependencies: { required: { stock: v } } }), code: tracing('mrp') })
    await ws.installAndEnable('base')
    const { runtime } = ws.createRuntime()
    await runtime.start()
    const info = async (id: string) => (await runtime.modulesInfo()).find((m) => m.id === id)!

    expect(await info('mrp')).toMatchObject({ opensWith: ['stock'], closesWith: [], locked: false })
    expect(await runtime.setEnabled('mrp', true)).toEqual(['stock', 'mrp'])
    expect(await info('stock')).toMatchObject({ installState: 'NOT_INSTALLED', nextState: 'ENABLED', closesWith: ['mrp'] })
    expect(await runtime.setEnabled('stock', false)).toEqual(['mrp', 'stock'])
    expect(await runtime.setEnabled('stock', false)).toEqual([])
    await expect(runtime.setEnabled('base', false)).rejects.toThrow(/kapatılamaz/)
    await runtime.stop()
  })

  it('kurulum işlemleri: bağımlılık kontrolü, migration, disable/uninstall koruması, upgrade', async () => {
    ws.addModule({
      id: 'base',
      manifest: manifestFor('base', {
        capabilities: ['migrations'],
        data: { tables: [{ name: 'base_companies', scope: 'global' }] },
      }),
      migrations: { '0001_companies.sql': 'CREATE TABLE base_companies (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL);' },
    })
    const salesDir = ws.addModule({
      id: 'sales',
      manifest: manifestFor('sales', {
        dependencies: { required: { base: v } },
        capabilities: ['migrations'],
        data: { tables: [{ name: 'sales_orders', scope: 'company' }] },
      }),
      migrations: {
        '0001_orders.sql':
          'CREATE TABLE sales_orders (id TEXT PRIMARY KEY NOT NULL, company_id TEXT NOT NULL REFERENCES base_companies(id));\n' +
          'CREATE INDEX sales_orders_company_idx ON sales_orders (company_id);',
      },
    })
    const { runtime } = ws.createRuntime()

    await expect(runtime.install('sales')).rejects.toThrow(/required bağımlılık "base"/)
    expect(await runtime.install('base')).toEqual(['0001_companies.sql'])
    await expect(runtime.install('base')).rejects.toBeInstanceOf(ConflictError)
    expect(await runtime.install('sales')).toEqual(['0001_orders.sql'])
    expect(await ws.db.reader().all('SELECT module_id, name FROM core_migrations ORDER BY module_id')).toEqual([
      { module_id: 'base', name: '0001_companies.sql' },
      { module_id: 'sales', name: '0001_orders.sql' },
    ])

    await expect(runtime.enable('sales')).rejects.toThrow(/"base" uygun durumda değil \(INSTALLED\)/)
    await runtime.enable('base')
    await runtime.enable('sales')
    await expect(runtime.disable('base')).rejects.toThrow(/required bağımlılığı: sales/)
    await expect(runtime.uninstall('base')).rejects.toThrow(/önce devre dışı/)

    const first = ws.createRuntime()
    await first.runtime.start()
    expect(first.runtime.order).toEqual(['base', 'sales'])
    await first.runtime.stop()

    // Kod sürümü ilerledi + yeni migration: upgrade çalışana kadar modül runtime'a alınmaz
    writeFileSync(
      join(salesDir, 'module.json'),
      JSON.stringify(
        manifestFor('sales', {
          version: '1.1.0',
          dependencies: { required: { base: v } },
          capabilities: ['migrations'],
          data: { tables: [{ name: 'sales_orders', scope: 'company' }] },
        })
      )
    )
    writeFileSync(join(salesDir, 'infrastructure', 'migrations', '0002_note.sql'), "ALTER TABLE sales_orders ADD COLUMN note TEXT NOT NULL DEFAULT '';")
    // PDF 5.4: upgrade öncesi otomatik yedek; yedek alınamazsa upgrade yapılmaz
    await expect(
      ws.createRuntime({ backup: () => Promise.reject(new Error('disk dolu')) }).runtime.upgrade('sales')
    ).rejects.toThrow(/disk dolu/)
    const backups: string[] = []
    const stale = ws.createRuntime({
      backup: async (label) => {
        backups.push(await ws.db.backup(join(ws.dir, 'backups', `${label}.db`)))
        return backups.at(-1)!
      },
    })
    await stale.runtime.start()
    expect(stale.runtime.status().find((s) => s.id === 'sales')!.failure?.reason).toMatch(/upgrade gerekli/)
    expect(await stale.runtime.upgrade('sales')).toEqual(['0002_note.sql'])
    expect(backups).toEqual([join(ws.dir, 'backups', 'sales-1.0.0-to-1.1.0.db')])
    const snapshot = new Database(backups[0]!, { readonly: true })
    expect(snapshot.prepare("SELECT name FROM pragma_table_info('sales_orders')").all().map((c) => (c as { name: string }).name)).not.toContain('note')
    snapshot.close()
    expect(statSync(backups[0]!).mode & 0o777).toBe(0o600)
    await stale.runtime.stop()

    const upgraded = ws.createRuntime()
    await upgraded.runtime.start()
    expect(upgraded.runtime.status().find((s) => s.id === 'sales')).toMatchObject({ state: 'READY', version: '1.1.0' })
    await upgraded.runtime.stop()

    // Uygulanmış migration değiştirilemez
    writeFileSync(join(salesDir, 'infrastructure', 'migrations', '0002_note.sql'), 'SELECT 1;')
    await expect(ws.createRuntime().runtime.upgrade('sales')).rejects.toThrow(/uygulanmış migration değiştirilmiş/)

    // disable → uninstall (veri korunur)
    await runtime.disable('sales')
    await runtime.uninstall('sales')
    expect((await ws.db.reader().get<{ n: number }>("SELECT COUNT(*) n FROM sqlite_master WHERE name = 'sales_orders'"))!.n).toBe(1)
  })

  it('company kapsamlı tabloda company_id ve indeks yoksa kurulum reddedilir', async () => {
    ws.addModule({
      id: 'leaky',
      manifest: manifestFor('leaky', { capabilities: ['migrations'], data: { tables: [{ name: 'leaky_items', scope: 'company' }] } }),
      migrations: { '0001.sql': 'CREATE TABLE leaky_items (id TEXT PRIMARY KEY NOT NULL, company_id TEXT);' },
    })
    await expect(ws.createRuntime().runtime.install('leaky')).rejects.toThrow(/şema kuralları/)
    // Kurulum tek transaction: tablo, migration kaydı ve kurulum durumu geri alınır
    expect(await ws.db.reader().all("SELECT name FROM sqlite_master WHERE name = 'leaky_items'")).toEqual([])
    expect(await ws.db.reader().all('SELECT * FROM core_migrations')).toEqual([])
    expect(await ws.db.reader().all('SELECT * FROM core_modules')).toEqual([])
  })
  it('şema builder migration’ı (defineMigration) çalışır; sahiplik, taşınabilirlik ve biçim denetlenir', async () => {
    const builder = (body: string) => `export default { kind: 'atlas.migration', up(schema) { ${body} } }`
    ws.addModule({
      id: 'crm',
      manifest: manifestFor('crm', { capabilities: ['migrations'], data: { tables: [{ name: 'crm_contacts', scope: 'company' }] } }),
      migrations: {
        '0001_contacts.mjs': builder(`
          schema.createTable('crm_contacts', (t) => {
            t.string('id').primary().notNullable()
            t.string('company_id').notNullable()
            t.string('name').notNullable()
            t.integer('version').notNullable().defaultTo(1)
            t.index(['company_id', 'id'], 'crm_contacts_company_idx')
          })`),
      },
    })
    expect(await ws.createRuntime().runtime.install('crm')).toEqual(['0001_contacts.mjs'])
    const columns = await ws.db.reader().all<{ name: string }>("SELECT name FROM pragma_table_info('crm_contacts')")
    expect(columns.map((c) => c.name)).toEqual(['id', 'company_id', 'name', 'version'])

    const reject = async (id: string, file: string, body: string, error: RegExp) => {
      ws.addModule({
        id,
        manifest: manifestFor(id, { capabilities: ['migrations'], data: { tables: [{ name: `${id}_items`, scope: 'global' }] } }),
        migrations: { [file]: body },
      })
      await expect(ws.createRuntime().runtime.install(id)).rejects.toThrow(error)
      expect(await ws.db.reader().all('SELECT name FROM core_migrations WHERE module_id = ?', [id])).toEqual([])
    }
    // Başka modülün tablosu
    await reject('thief', '0001.mjs', builder(`schema.alterTable('crm_contacts', (t) => { t.string('x') })`), /sahiplik ihlali/)
    // Taşınabilirlik: AUTOINCREMENT üreten increments()
    await reject('legacy', '0001.mjs', builder(`schema.createTable('legacy_items', (t) => { t.increments('id') })`), /taşınabilirlik/)
    // defineMigration() biçiminde değil
    await reject('raw', '0001.mjs', 'export default async function up() {}', /defineMigration/)
    // Builder ham SQL açmaz
    await reject('sneaky', '0001.mjs', builder(`schema.raw('DROP TABLE crm_contacts')`), /schema.raw is not a function/)
    expect(await ws.db.reader().get("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'crm_contacts'")).toEqual({ n: 1 })
  })
})
