/**
 * Kullanıcı bazlı yetki (ADR-0034) ve modül açıp kapatma: rolün üstüne kişiye verilen/alınan izin, yetki dağıtma
 * hakkının sınırları, bağımlılıklarıyla açılıp kapanan modüller.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

interface Access {
  fingerprint: string
  locked: string | null
  canDelegate: boolean
  delegated: string[]
  modules: Array<{ id: string; name: string; editable: boolean; level: string; permissions: Array<{ name: string; granted: boolean; fromRole: boolean }> }>
}
interface Module {
  id: string
  installState: string
  nextState: string
  locked: boolean
  opensWith: string[]
  closesWith: string[]
}

const PASSWORD = 'Gizli-Anahtar-2026'

describe('Yetki yönetimi', () => {
  let harness: HttpHarness
  let companyId: string
  let adminId: string
  const ids: Record<string, string> = {}

  const run = <T>(name: string, input: unknown, asUser?: string) => harness.dispatch<T>(name, input, companyId, asUser)
  const accessOf = (userId: string, asUser?: string) =>
    harness.query<Access>('base.get-user-access.v1', { userId }, companyId, asUser)
  const save = async (userId: string, module: string, permissions: string[], asUser?: string) => {
    const { fingerprint } = await accessOf(userId, asUser)
    return run('base.set-user-access.v1', { userId, fingerprint, modules: [module], permissions }, asUser)
  }
  const permission = async (userId: string, name: string) =>
    (await accessOf(userId)).modules.flatMap((m) => m.permissions).find((p) => p.name === name)!

  beforeAll(async () => {
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'example'],
      env: { RATE_LIMIT_PER_MINUTE: '300', AUTH_RATE_LIMIT_PER_MINUTE: '60' },
    })
    const setup = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Yönetici', email: 'admin@acme.test', password: PASSWORD },
    })
    companyId = setup.companyId
    adminId = setup.userId
    const role = await run<{ id: string }>('base.create-role.v1', {
      name: 'Not yazarı',
      permissions: ['example.note.read', 'example.note.create'],
    })
    for (const name of ['ayse', 'deniz'])
      ids[name] = (
        await run<{ id: string }>('base.create-user.v1', { name, email: `${name}@acme.test`, password: PASSWORD, roleIds: [role.id] })
      ).id
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('kişiden alınan izin sayfayı kapatır, kişiye verilen izin açar; rolü paylaşan kişi etkilenmez', async () => {
    const client = harness.client()
    await client.login('ayse@acme.test', PASSWORD)
    expect((await client.get('/example/notes')).status).toBe(200)
    expect((await client.get('/contacts/partners')).status).toBe(403)

    await save(ids.ayse!, 'example', [], adminId)
    await save(ids.ayse!, 'contacts', ['contacts.partner.read'], adminId)
    expect((await client.get('/example/notes')).status).toBe(403)
    expect((await client.get('/contacts/partners')).status).toBe(200)
    expect((await permission(ids.deniz!, 'example.note.read')).granted).toBe(true)

    // Rolle aynı seçim kişiye özel kayıt bırakmaz.
    await save(ids.ayse!, 'example', ['example.note.read', 'example.note.create'], adminId)
    const list = await harness.query<Array<{ userId: string; overrides: number }>>('base.list-user-access.v1', {}, companyId, adminId)
    expect(list.find((u) => u.userId === ids.ayse)!.overrides).toBe(1)
  })

  it('arada değişen yetkinin üstüne yazılmaz; modülde olmayan izin reddedilir', async () => {
    const { fingerprint } = await accessOf(ids.ayse!)
    await save(ids.ayse!, 'example', ['example.note.read'], adminId)
    const stale = { userId: ids.ayse, fingerprint, modules: ['example'], permissions: [] }
    await expect(run('base.set-user-access.v1', stale, adminId)).rejects.toThrow(/siz düzenlerken değişti/)
    await expect(save(ids.ayse!, 'example', ['contacts.partner.read'], adminId)).rejects.toThrow(/bu modüllerde yok/)
  })

  it('yetki dağıtma hakkı verilen kullanıcı yalnızca kendi modüllerinde başkalarını düzenler', async () => {
    await expect(accessOf(ids.ayse!, ids.deniz)).rejects.toThrow()
    await run('base.set-access-delegation.v1', { userId: ids.deniz, modules: ['contacts'] }, adminId)

    const seen = await accessOf(ids.ayse!, ids.deniz)
    expect(seen.canDelegate).toBe(false)
    expect(seen.modules.filter((m) => m.editable).map((m) => m.id)).toEqual(['contacts'])
    await save(ids.ayse!, 'contacts', ['contacts.partner.read', 'contacts.partner.create'], ids.deniz)
    expect((await permission(ids.ayse!, 'contacts.partner.create')).granted).toBe(true)

    await expect(save(ids.ayse!, 'example', [], ids.deniz)).rejects.toThrow(/düzenleme hakkınız yok/)
    await expect(save(ids.deniz!, 'contacts', ['contacts.partner.read'], ids.deniz)).rejects.toThrow(/Kendi yetkilerinizi/)
    await expect(save(adminId, 'contacts', [], ids.deniz)).rejects.toThrow(/bütün izinlere sahiptir/)
    await expect(run('base.set-access-delegation.v1', { userId: ids.ayse, modules: ['*'] }, ids.deniz)).rejects.toThrow(/yalnızca bir sistem yöneticisi/)

    // Sistem yönetimi modülü verilse de kurulumun tamamını etkileyen izin dağıtılamaz.
    await run('base.set-access-delegation.v1', { userId: ids.deniz, modules: ['base'] }, adminId)
    await expect(save(ids.ayse!, 'base', ['base.module.manage'], ids.deniz)).rejects.toThrow(/yalnızca bir sistem yöneticisi/)
    await expect(run('base.create-role.v1', { name: 'Kaçak', permissions: ['base.access.manage'] }, adminId)).rejects.toThrow(/rolle verilemez/)

    await run('base.set-access-delegation.v1', { userId: ids.deniz, modules: [] }, adminId)
    await expect(accessOf(ids.ayse!, ids.deniz)).rejects.toThrow()
  })

  it('şirketten çıkarılan kullanıcı eski kişisel yetkileriyle dönmez', async () => {
    const role = (await harness.query<Array<{ id: string; name: string }>>('base.list-roles.v1', {}, companyId)).find((r) => r.name === 'Not yazarı')!
    await run('base.set-user-roles.v1', { userId: ids.ayse, roleIds: [] })
    await run('base.set-user-roles.v1', { userId: ids.ayse, roleIds: [role.id] })
    expect((await permission(ids.ayse!, 'contacts.partner.read')).granted).toBe(false)
  })

  it('ekrandan yirmiden çok izin birlikte kaydedilir', async () => {
    const client = harness.client()
    await client.login('admin@acme.test', PASSWORD)
    expect((await client.get('/base/access?module=contacts')).text).toContain('Cariler')
    const page = await client.get(`/base/access/${ids.ayse}`)
    expect(page.status).toBe(200)
    expect(page.text).toContain('Yetki dağıtma hakkı')

    const access = await accessOf(ids.ayse!)
    const all = access.modules.flatMap((m) => m.permissions.map((p) => p.name))
    expect(all.length).toBeGreaterThan(20)
    const body = new URLSearchParams({ _csrf: client.csrfToken, fingerprint: access.fingerprint })
    for (const m of access.modules) body.append('modules[]', m.id)
    for (const name of all) body.append('permissions[]', name)
    const saved = await client.request('POST', `/base/access/${ids.ayse}`, {
      body: body.toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
    expect(saved.status).toBe(303)
    expect((await accessOf(ids.ayse!)).modules.map((m) => m.level)).toEqual(['full', 'full', 'full'])

    // Rol formu aynı yoldan geçer.
    const role = new URLSearchParams({ _csrf: client.csrfToken, name: 'Geniş rol' })
    const many = all.filter((p) => p !== 'base.module.manage')
    for (const name of many) role.append('permissions[]', name)
    const created = await client.request('POST', '/base/roles', {
      body: role.toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
    expect(created.status).toBe(303)
    const roles = await harness.query<Array<{ name: string; permissions: string[] }>>('base.list-roles.v1', {}, companyId)
    expect(roles.find((r) => r.name === 'Geniş rol')!.permissions).toHaveLength(many.length)
  })

  it('modül bağımlılıklarıyla açılır, bağlı modüllerle kapanır; etkisi yeniden başlatmayı bekler', async () => {
    const modules = () => harness.query<Module[]>('base.list-modules.v1', {}, companyId)
    const state = async (id: string) => (await modules()).find((m) => m.id === id)!
    expect((await state('base')).locked).toBe(true)
    await expect(run('base.set-module-enabled.v1', { id: 'base', enabled: false }, adminId)).rejects.toThrow(/kapatılamaz/)
    await expect(run('base.set-module-enabled.v1', { id: 'example', enabled: false }, ids.deniz)).rejects.toThrow()

    expect((await state('stock')).opensWith).toEqual(['product'])
    expect(await run('base.set-module-enabled.v1', { id: 'stock', enabled: true }, adminId)).toEqual({ changed: ['product', 'stock'] })
    expect(await state('stock')).toMatchObject({ installState: 'NOT_INSTALLED', nextState: 'ENABLED' })
    expect((await state('product')).closesWith).toEqual(['stock'])
    expect(await run('base.set-module-enabled.v1', { id: 'product', enabled: false }, adminId)).toEqual({ changed: ['stock', 'product'] })
    expect((await state('stock')).nextState).toBe('DISABLED')

    const client = harness.client()
    await client.login('admin@acme.test', PASSWORD)
    expect((await client.get('/base/modules')).status).toBe(200)
    expect((await client.post('/base/modules/example/toggle', { enabled: 'false' })).status).toBe(303)
    const after = (await client.get('/base/modules')).text
    expect(after).toContain('kapanacak')
    // Test süreci gözetmen altında değildir: düğme yerine elle başlatma yazılır.
    expect(after).toContain('elle yeniden başlatın')
    await expect(run('base.restart-application.v1', {}, adminId)).rejects.toThrow(/elle yeniden başlatın/)
  })
})
