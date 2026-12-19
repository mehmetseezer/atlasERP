/**
 * Base modülü kimlik sağlayıcı olarak (ADR-0008, Base kabul kriterleri 2 ve 6):
 * gerçek giriş ekranı, şirket bazında rol ve izin, şirket değiştirme,
 * son sistem yöneticisi koruması. Kimlik Base'ten gelir; bellek içi depo yok.
 */
import Database from 'better-sqlite3'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const AYSE = { email: 'Ayse@Acme.test', password: 'Gizli-Anahtar-2026' }
const JSON_ACCEPT = { accept: 'application/json' }

describe('Base kimlik sağlayıcı (HTTP)', () => {
  let harness: HttpHarness
  let companyA: string
  let companyB: string
  let ayseId: string
  let adminId: string
  let adminRoleId: string

  beforeAll(async () => {
    harness = await startHttpApp({
      installModules: ['base', 'example'],
      env: {
        RATE_LIMIT_PER_MINUTE: '300',
        AUTH_RATE_LIMIT_PER_MINUTE: '60',
        AUTH_ACCOUNT_FREE_ATTEMPTS: '5',
      },
    })
    const setup = await harness.dispatch<{
      companyId: string
      userId: string
      roleId: string
    }>('base.setup-installation.v1', {
      company: {
        code: 'ACME',
        legalName: 'Acme Ticaret A.Ş.',
        taxNumber: '1234567890',
      },
      admin: {
        name: 'Sistem Yöneticisi',
        email: ADMIN.email,
        password: ADMIN.password,
      },
    })
    companyA = setup.companyId
    adminId = setup.userId
    adminRoleId = setup.roleId
    companyB = (
      await harness.dispatch<{ id: string }>(
        'base.create-company.v1',
        { code: 'BETA', legalName: 'Beta Lojistik Ltd. Şti.' },
        companyA
      )
    ).id
    const writer = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      {
        name: 'Not yazarı',
        permissions: ['example.note.read', 'example.note.create'],
      },
      companyA
    )
    const reader = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      { name: 'Not okuyucu', permissions: ['example.note.read'] },
      companyB
    )
    ayseId = (
      await harness.dispatch<{ id: string }>('base.create-user.v1', { name: 'Ayşe Demir', email: AYSE.email }, companyA)
    ).id
    await harness.dispatch('base.set-user-password.v1', { id: ayseId, password: AYSE.password }, companyA)
    await harness.dispatch('base.set-user-roles.v1', { userId: ayseId, roleIds: [writer.id] }, companyA)
    await harness.dispatch('base.set-user-roles.v1', { userId: ayseId, roleIds: [reader.id] }, companyB)
  }, 90_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('yanlış parola 401 ve genel hata mesajı; kullanıcı olup olmadığı belli olmaz', async () => {
    const client = harness.client()
    const wrong = await client.login(AYSE.email, 'yanlis-parola-123')
    expect(wrong.status).toBe(401)
    expect(wrong.text).toContain('E-posta veya parola hatalı.')
    const unknown = await client.login('yok@acme.test', 'yanlis-parola-123')
    expect(unknown.status).toBe(401)
    expect(unknown.text).toContain('E-posta veya parola hatalı.')
  })

  it('doğru parolayla giriş yapar; e-posta büyük/küçük harf duyarsız; ad ve şirket kabukta görünür', async () => {
    const client = harness.client()
    const login = await client.login(AYSE.email.toLowerCase(), AYSE.password)
    expect(login.status).toBe(303)
    const home = await client.get('/')
    expect(home.status).toBe(200)
    expect(home.text).toContain('Ayşe Demir')
    expect(home.text).toContain('Acme Ticaret A.Ş.')
    expect(home.text).toContain('Beta Lojistik Ltd. Şti.')
    expect(home.text).toContain('href="/example/notes"')
  })

  it('aynı kullanıcı iki şirkette farklı rollerle çalışır; şirket değişince izin değişir', async () => {
    const client = harness.client()
    await client.login(AYSE.email, AYSE.password)
    await client.get('/example/notes')
    expect((await client.post('/example/notes', { title: 'A notu' }, JSON_ACCEPT)).status).toBe(303)

    expect((await client.post('/company/switch', { company_id: companyB })).status).toBe(303)
    expect((await client.get('/example/notes')).status).toBe(200)
    const denied = await client.post('/example/notes', { title: 'B notu' }, JSON_ACCEPT)
    expect(denied.status).toBe(403)

    const db = new Database(harness.dbFile, { readonly: true })
    try {
      expect(db.prepare('SELECT company_id, title FROM example_notes').all()).toEqual([
        { company_id: companyA, title: 'A notu' },
      ])
    } finally {
      db.close()
    }
  })

  it('kurulumda ve yeni şirkette şablon roller yüklenir; rolün kullanıcıları listelenir (kabul kriteri 1)', async () => {
    for (const company of [companyA, companyB]) {
      const roles = await harness.query<Array<{ name: string; permissions: string[] }>>(
        'base.list-roles.v1',
        {},
        company
      )
      expect(roles.map((r) => r.name)).toEqual(
        expect.arrayContaining(['Şirket yöneticisi', 'Onaylayıcı', 'Salt okuma'])
      )
      expect(roles.find((r) => r.name === 'Onaylayıcı')!.permissions).toContain('base.approval.read')
    }
    const users = await harness.query<Array<{ email: string }>>(
      'base.list-users-by-role.v1',
      { roleId: adminRoleId },
      companyA
    )
    expect(users.map((u) => u.email)).toEqual([ADMIN.email])
  })

  it('üyesi olmadığı şirkete geçemez (403)', async () => {
    const client = harness.client()
    await client.login(AYSE.email, AYSE.password)
    await client.get('/')
    expect((await client.post('/company/switch', { company_id: 'baska-sirket' })).status).toBe(403)
  })

  it('sistem yöneticisi rolü sonradan kurulan modüllerin izinlerine de sahiptir', async () => {
    const client = harness.client()
    expect((await client.login(ADMIN.email, ADMIN.password)).status).toBe(303)
    await client.get('/example/notes')
    expect((await client.post('/example/notes', { title: 'Yönetici notu' }, JSON_ACCEPT)).status).toBe(303)
  })

  it('son sistem yöneticisi pasife alınamaz ve rolü kaldırılamaz (iş kuralı 1)', async () => {
    await expect(
      harness.dispatch('base.update-user.v1', { id: adminId, version: 1, isActive: false }, companyA)
    ).rejects.toThrow(/Son sistem yöneticisinin/)
    await expect(
      harness.dispatch('base.set-user-roles.v1', { userId: adminId, roleIds: [] }, companyA)
    ).rejects.toThrow(/Son sistem yöneticisinin/)
  })

  it('GetManagerOf: rolün bağlı olduğu rolün aktif sahibi yönetici olarak döner; döngü reddedilir', async () => {
    const head = await harness.dispatch<{ id: string; version: number }>(
      'base.create-role.v1',
      { name: 'Bölge müdürü', permissions: [] },
      companyA
    )
    const rep = await harness.dispatch<{ id: string; reportsToRoleId: string | null }>(
      'base.create-role.v1',
      { name: 'Bölge temsilcisi', permissions: [], reportsToRoleId: head.id },
      companyA
    )
    expect(rep.reportsToRoleId).toBe(head.id)
    const zeynep = await harness.dispatch<{ id: string }>(
      'base.create-user.v1',
      { name: 'Zeynep Kaya', email: 'zeynep@acme.test' },
      companyA
    )
    const ali = await harness.dispatch<{ id: string }>(
      'base.create-user.v1',
      { name: 'Ali Yılmaz', email: 'ali@acme.test' },
      companyA
    )
    await harness.dispatch('base.set-user-roles.v1', { userId: ali.id, roleIds: [rep.id] }, companyA)
    expect(await harness.query('base.get-manager-of.v1', { userId: ali.id }, companyA)).toBeNull()

    await harness.dispatch('base.set-user-roles.v1', { userId: zeynep.id, roleIds: [head.id] }, companyA)
    const manager = await harness.query<{ userId: string; roleId: string; source: string }>(
      'base.get-manager-of.v1',
      { userId: ali.id },
      companyA
    )
    expect(manager).toMatchObject({ userId: zeynep.id, roleId: head.id, source: 'role' })

    await expect(
      harness.dispatch('base.update-role.v1', { id: head.id, version: head.version, reportsToRoleId: rep.id }, companyA)
    ).rejects.toThrow(/alt rolüne bağlanamaz/)
    await expect(
      harness.dispatch(
        'base.update-role.v1',
        { id: head.id, version: head.version, reportsToRoleId: head.id },
        companyA
      )
    ).rejects.toThrow()
  })

  it('şirket yöneticisi başka şirketin kullanıcısına ve sistem yöneticisine dokunamaz', async () => {
    const manager = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      {
        name: 'Kullanıcı yöneticisi',
        permissions: ['base.user.read', 'base.user.manage', 'base.company.manage'],
      },
      companyB
    )
    const mert = (
      await harness.dispatch<{ id: string }>(
        'base.create-user.v1',
        { name: 'Mert Kaya', email: 'mert@beta.test' },
        companyB
      )
    ).id
    await harness.dispatch('base.set-user-roles.v1', { userId: mert, roleIds: [manager.id] }, companyB)
    const onlyA = (
      await harness.dispatch<{ id: string }>(
        'base.create-user.v1',
        { name: 'Ece Yıldız', email: 'ece@acme.test' },
        companyA
      )
    ).id
    await harness.dispatch('base.set-user-roles.v1', { userId: onlyA, roleIds: [] }, companyA)

    // Yalnızca A'daki kullanıcı B yöneticisine "bulunamadı" görünür
    await expect(
      harness.dispatch('base.set-user-password.v1', { id: onlyA, password: 'Baska-Biri-2026x' }, companyB, mert)
    ).rejects.toThrow(/Kullanıcı bulunamadı/)
    // B'de üyesi olmayan sistem yöneticisi de görünmez
    await expect(
      harness.dispatch('base.set-user-password.v1', { id: adminId, password: 'Ele-Gecirme-2026' }, companyB, mert)
    ).rejects.toThrow(/Kullanıcı bulunamadı/)
    // Başka şirketin bilgisi değiştirilemez
    await expect(
      harness.dispatch(
        'base.update-company.v1',
        { id: companyA, version: 1, code: 'ACME', legalName: 'Değişti' },
        companyB,
        mert
      )
    ).rejects.toThrow(/Yalnızca çalıştığınız şirketin/)
    // Sistem yöneticisi rolü yönetici olmayan biri tarafından verilemez
    const managerA = await harness.dispatch<{ id: string }>(
      'base.create-role.v1',
      {
        name: 'Kullanıcı yöneticisi',
        permissions: ['base.user.read', 'base.user.manage'],
      },
      companyA
    )
    await harness.dispatch('base.set-user-roles.v1', { userId: mert, roleIds: [managerA.id] }, companyA)
    // Aynı şirketteki sistem yöneticisinin parolası değiştirilemez
    await expect(
      harness.dispatch('base.set-user-password.v1', { id: adminId, password: 'Ele-Gecirme-2026' }, companyA, mert)
    ).rejects.toThrow(/yalnızca bir sistem yöneticisi/)
    await expect(
      harness.dispatch('base.set-user-roles.v1', { userId: mert, roleIds: [adminRoleId] }, companyA, mert)
    ).rejects.toThrow(/yalnızca bir sistem yöneticisi verebilir/)
  })

  it('yönetim ekranları: kullanıcı, rol ve şirket formları uçtan uca çalışır', async () => {
    const client = harness.client()
    await client.login(ADMIN.email, ADMIN.password)
    const home = await client.get('/')
    expect(home.text).toContain('Sistem yönetimi')

    // Rol oluştur (izin kataloğu modül bazında listelenir)
    const roleForm = await client.get('/base/roles/new')
    expect(roleForm.status).toBe(200)
    expect(roleForm.text).toContain('value="example.note.create"')
    const createdRole = await client.request('POST', '/base/roles', {
      body: new URLSearchParams([
        ['_csrf', client.csrfToken],
        ['name', 'Satış temsilcisi'],
        ['permissions[]', 'example.note.read'],
        ['permissions[]', 'base.user.read'],
      ]).toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
    expect(createdRole.status).toBe(303)
    const rolePage = await client.get(createdRole.headers.get('location')!)
    expect(rolePage.text).toContain('Rol kaydedildi.')
    expect(rolePage.text).toMatch(/value="example\.note\.read"[^>]*checked/)
    const roleId = /\/base\/roles\/([0-9A-Z]+)/.exec(createdRole.headers.get('location')!)![1]!

    // Kullanıcı oluştur: geçersiz e-posta formda gösterilir, sonra başarıyla kaydedilir
    await client.get('/base/users/new')
    const invalid = await client.post('/base/users', {
      name: 'Selin Ak',
      email: 'gecersiz',
    })
    expect(invalid.status).toBe(422)
    expect(invalid.text).toContain('geçerli bir e-posta değil')
    // Parola kurala uymazsa kullanıcı da oluşturulmaz (tek transaction)
    const weak = await client.post('/base/users', {
      name: 'Selin Ak',
      email: 'selin@acme.test',
      password: 'Selin-Gizli-2026',
    })
    expect(weak.status).toBe(422)
    expect(weak.text).toContain('e-posta adresinizi içeremez')
    const created = await client.request('POST', '/base/users', {
      body: new URLSearchParams([
        ['_csrf', client.csrfToken],
        ['name', 'Selin Ak'],
        ['email', 'selin@acme.test'],
        ['password', 'Ozel-Anahtar-2026'],
        ['roleIds[]', roleId],
      ]).toString(),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
    expect(created.status).toBe(303)
    const userPage = await client.get(created.headers.get('location')!)
    expect(userPage.text).toContain('Selin Ak')
    expect(userPage.text).toContain('Parola tanımlı')
    expect(userPage.text).toMatch(new RegExp(`value="${roleId}"[^>]*checked`))
    expect((await harness.client().login('selin@acme.test', 'Ozel-Anahtar-2026')).status).toBe(303)

    const list = await client.get('/base/users')
    expect(list.text).toContain('selin@acme.test')

    // Şirketler: geçersiz VKN reddedilir
    const companies = await client.get('/base/companies')
    expect(companies.text).toContain('Acme Ticaret A.Ş.')
    await client.get('/base/companies/new')
    const badTax = await client.post('/base/companies', {
      code: 'GAMA',
      legalName: 'Gama A.Ş.',
      taxNumber: '1234567891',
      currencyCode: 'TRY',
      fiscalYearStart: '1',
    })
    expect(badTax.status).toBe(422)
    expect(badTax.text).toContain('geçerli bir VKN değil')
  })

  it('yetkisi olmayan kullanıcı yönetim ekranlarını göremez', async () => {
    const client = harness.client()
    await client.login(AYSE.email, AYSE.password)
    expect((await client.get('/base/users', JSON_ACCEPT)).status).toBe(403)
    expect((await client.get('/')).text).not.toContain('Sistem yönetimi')
  })

  it('pasife alınan kullanıcının oturumu kapanır ve yeniden giremez', async () => {
    const client = harness.client()
    await client.login(AYSE.email, AYSE.password)
    expect((await client.get('/example/notes')).status).toBe(200)
    await harness.dispatch('base.update-user.v1', { id: ayseId, version: 1, isActive: false }, companyA)
    expect((await client.get('/example/notes', JSON_ACCEPT)).status).toBe(401)
    expect((await harness.client().login(AYSE.email, AYSE.password)).status).toBe(401)
  })

  it('parolalar yalnızca Argon2id özeti olarak Core tablosunda durur; girişler audit kaydına düşer', async () => {
    const db = new Database(harness.dbFile, { readonly: true })
    try {
      const hashes = db.prepare('SELECT password_hash FROM core_credentials').all() as Array<{ password_hash: string }>
      expect(hashes.length).toBe(3) // yönetici, Ayşe, Selin
      for (const { password_hash } of hashes) {
        expect(password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
        expect(password_hash).not.toContain(AYSE.password)
      }
      const logins = db
        .prepare("SELECT outcome, COUNT(*) AS n FROM core_audit_log WHERE action = 'auth.login' GROUP BY outcome")
        .all()
      expect(logins).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ outcome: 'success' }),
          expect.objectContaining({ outcome: 'denied' }),
        ])
      )
    } finally {
      db.close()
    }
  })
})
