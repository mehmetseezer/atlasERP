/**
 * Ana sayfa (ADR-0035): modül bileşenleri izne göre görünür, kullanıcı kendi düzenini kaydeder, yönetici şirketin
 * varsayılanını belirler. Bütün modüller kuruludur; her bileşen boş ve dolu veriyle açılır.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const CRM = { email: 'crm@acme.test', password: 'Mavi-Deniz-Kalem-41' }
const NOBODY = { email: 'yeni@acme.test', password: 'Kirmizi-Dag-Defter-73' }
const ADDONS = join(import.meta.dirname, '..', '..', '..', 'addons')
const manifestOf = (name: string) => join(ADDONS, name, 'module.json')
/** Örnek dışındaki bütün modüller, bağımlılık sırasında */
const MODULES: string[] = []
const add = (name: string): void => {
  if (MODULES.includes(name)) return
  const { dependencies } = JSON.parse(readFileSync(manifestOf(name), 'utf8')) as { dependencies: { required: Record<string, string> } }
  Object.keys(dependencies.required).forEach(add)
  MODULES.push(name)
}
readdirSync(ADDONS).filter((name) => name !== 'example' && existsSync(manifestOf(name))).forEach(add)

const widgetsIn = (html: string) => [...html.matchAll(/data-widget="([^"]+)"/g)].map((m) => m[1])
const FAILED = /şu anda yüklenemiyor|görme izniniz yok/

describe('Ana sayfa', () => {
  let harness: HttpHarness
  let companyId: string
  let adminId: string
  let admin: CookieClient
  let crm: CookieClient

  const userWith = async (name: string, login: { email: string; password: string }, permissions: string[]) => {
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name, permissions }, companyId)
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name, email: login.email, roleIds: [role.id] }, companyId)
    await harness.dispatch('base.set-user-password.v1', { id: user.id, password: login.password }, companyId)
    const client = harness.client()
    await client.login(login.email, login.password)
    return { client, id: user.id }
  }
  const save = (client: CookieClient, items: unknown, scope?: string) => client.post('/home', { layout: JSON.stringify({ items }), ...(scope ? { scope } : {}) })

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: MODULES })
    const setup = await harness.dispatch<{ companyId: string; userId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    adminId = setup.userId
    admin = harness.client()
    await admin.login(ADMIN.email, ADMIN.password)
    crm = (await userWith('CRM uzmanı', CRM, ['crm.workspace.read', 'crm.activity.read'])).client
  }, 180_000)

  afterAll(async () => {
    await harness?.close()
  })

  it('oturumsuz ziyaretçi yalnızca giriş formunu görür, düzenleme ekranına giremez', async () => {
    const guest = harness.client()
    const home = await guest.get('/')
    expect(home.text).toContain('data-testid="login-form"')
    expect(widgetsIn(home.text)).toEqual([])
    expect((await guest.get('/home/edit')).status).toBe(401)
    expect((await guest.get('/home/widget?id=platform.modules')).status).toBe(401)
  })

  it('yöneticinin düzenleyicisinde her modülün bileşeni vardır ve hepsi veriyle ya da boş durumuyla açılır', async () => {
    for (const dueOn of ['2020-01-15', '2099-01-15'])
      await harness.dispatch('crm.create-activity.v1', { kind: 'call', subject: `Arama ${dueOn}`, dueOn, ownerId: adminId }, companyId)
    const edit = await admin.get('/home/edit')
    expect(edit.status).toBe(200)
    const ids = [...edit.text.matchAll(/data-add="([^"]+)"/g)].map((m) => m[1]!)
    expect(MODULES.filter((m) => !ids.some((id) => id.startsWith(`${m}.`)))).toEqual([])
    for (const id of ids) {
      const { status, text } = await admin.get(`/home/widget?id=${id}`)
      expect([id, status, FAILED.test(text), widgetsIn(text)]).toEqual([id, 200, false, [id]])
    }
    const activities = (await admin.get('/home/widget?id=crm.my-activities')).text
    expect(activities).toMatch(/Arama 2020-01-15[\s\S]*is-late">15\.01\.2020[\s\S]*Arama 2099-01-15[\s\S]*ax-dash__value ">15\.01\.2099/)
  }, 60_000)

  it('düzenini değiştirmemiş kullanıcı yetkisine göre önerilen sayfayı görür', async () => {
    const home = await crm.get('/')
    expect(widgetsIn(home.text)).toEqual(['crm.my-activities', 'platform.notifications', 'platform.modules'])
    expect(home.text).not.toMatch(FAILED)
    const mine = widgetsIn((await admin.get('/')).text)
    expect(mine).toEqual(expect.arrayContaining(['base.approvals', 'sales.month-sales', 'finance.overdue-receivable', 'sales.trend']))
    expect(mine.length).toBeLessThanOrEqual(14)
  })

  it('karşılama alanı geciken işi sayar ve yalnızca izinli hızlı işlemleri gösterir', async () => {
    const hero = (html: string) => /<header class="ax-hero"[\s\S]*?<\/header>/.exec(html)?.[0] ?? ''
    const full = hero((await admin.get('/')).text)
    expect(full).toContain('href="/sales/orders/new"')
    expect(full).toContain('href="/finance/invoices/new"')
    expect(full).not.toContain('href="/crm/opportunities/new"')
    const late = await userWith('Fırsat sorumlusu', { email: 'firsat@acme.test', password: 'Teklif-Parola-12' }, ['crm.workspace.read', 'crm.activity.read', 'crm.opportunity.create'])
    for (const dueOn of ['2020-01-05', '2999-01-05']) await harness.dispatch('crm.create-activity.v1', { kind: 'call', subject: 'Teklif takibi', dueOn, ownerId: late.id }, companyId)
    const own = hero((await late.client.get('/')).text)
    expect(own).toMatch(/<b>1<\/b> geciken aktivite/)
    expect(own).toContain('href="/crm/opportunities/new"')
    expect(own).not.toContain('/sales/orders/new')
  })

  it('görme izni olmayan bileşen listelenmez, istenemez ve düzene yazılsa da gösterilmez', async () => {
    expect((await crm.get('/home/edit')).text).not.toContain('finance.')
    expect((await crm.get('/home/widget?id=finance.balances')).status).toBe(404)
    expect((await save(crm, [{ id: 'finance.balances' }, { id: 'crm.my-activities', size: 'large', rows: 10 }])).status).toBe(303)
    expect(widgetsIn((await crm.get('/')).text)).toEqual(['crm.my-activities'])
  })

  it('kişisel düzen yalnızca sahibini etkiler; kısayol yalnızca görülebilen sayfaya gider; sıfırlanınca varsayılan döner', async () => {
    await crm.get('/home/edit')
    const links = ['/crm/activities', '/finance/cashboxes', '//evil.test']
    const response = await save(crm, [{ id: 'platform.links', size: 'large', links }, { id: 'platform.modules', size: 'medium' }])
    expect(response.headers.get('location')).toBe('/?saved=own')
    const home = (await crm.get('/?saved=own')).text
    expect(widgetsIn(home)).toEqual(['platform.links', 'platform.modules'])
    expect(home).toContain('Ana sayfanız kaydedildi.')
    const links_ = [...home.matchAll(/class="ax-dash__link"/g)].length
    expect(links_).toBe(1)
    expect(home).toMatch(/href="\/crm\/activities" class="ax-dash__link"/)
    expect(widgetsIn((await admin.get('/')).text)).toContain('sales.month-sales')
    expect((await crm.post('/home/reset')).status).toBe(303)
    expect(widgetsIn((await crm.get('/')).text)).toEqual(['crm.my-activities', 'platform.notifications', 'platform.modules'])
  })

  it('boş düzen kaydedilebilir; bozuk düzen reddedilir', async () => {
    await crm.get('/home/edit')
    expect((await save(crm, [])).status).toBe(303)
    expect((await crm.get('/')).text).toContain('Ana sayfanız boş')
    expect((await crm.post('/home', { layout: 'x' })).status).toBe(422)
    await crm.post('/home/reset')
  })

  it('şirket varsayılanını yalnızca yetkili kişi belirler; kişisel düzeni olan etkilenmez', async () => {
    const layout = [{ id: 'platform.modules', size: 'large' }, { id: 'sales.trend', size: 'large' }]
    await crm.get('/home/edit')
    expect((await save(crm, layout, 'company')).status).toBe(403)
    await admin.get('/home/edit')
    expect((await save(admin, [{ id: 'base.approvals', size: 'small' }])).status).toBe(303)
    expect((await save(admin, layout, 'company')).headers.get('location')).toBe('/?saved=company')
    // Yetkisi olmayan bileşen o kullanıcının sayfasında yoktur.
    expect(widgetsIn((await crm.get('/')).text)).toEqual(['platform.modules'])
    expect(widgetsIn((await admin.get('/')).text)).toEqual(['base.approvals'])
  })

  it('hiçbir modüle erişemeyen kullanıcı boş durumu görür', async () => {
    const { client } = await userWith('Yetkisiz', NOBODY, ['crm.lead.read'])
    const home = await client.get('/')
    expect(home.status).toBe(200)
    expect(home.text).toContain('Henüz erişebileceğiniz bir modül yok')
    expect(widgetsIn(home.text)).toEqual([])
  })
})
