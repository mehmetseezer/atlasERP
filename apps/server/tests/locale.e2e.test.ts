/**
 * Dil desteği (ADR-0064): dil seçimi ve bütün modüllerin ekranlarının İngilizcesi. Ekranda kalan kaynak metin, kataloğun
 * çevirisi olduğu hâlde Türkçe görünen metindir; kayıt verisi (ülke, birim, rol adı) sayılmaz.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type CookieClient, type HttpHarness } from './http-harness.ts'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const ADDONS = join(ROOT, 'addons')
const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const MODULES: string[] = []
const add = (name: string): void => {
  if (MODULES.includes(name)) return
  const { dependencies } = JSON.parse(readFileSync(join(ADDONS, name, 'module.json'), 'utf8')) as { dependencies: { required: Record<string, string> } }
  Object.keys(dependencies.required).forEach(add)
  MODULES.push(name)
}
readdirSync(ADDONS).filter((name) => existsSync(join(ADDONS, name, 'module.json'))).forEach(add)

/** Çevirisi kaynağından farklı metinler */
const SOURCES = new Set(
  [join(ROOT, 'packages/ui/i18n/en.json'), ...MODULES.map((m) => join(ADDONS, m, 'i18n/en.json'))].flatMap((path) =>
    Object.entries(JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>).flatMap(([source, target]) => (target && target !== source ? [source] : []))
  )
)
/** Kurulumla gelen kayıtların (rol, birim, vergi, ödeme koşulu) adları: metin değil, kullanıcının değiştirebildiği veridir. */
const DATA = new Set([
  ...['Sistem yöneticisi', 'Şirket yöneticisi', 'Onaylayıcı', 'Görüntüleyici', 'Salt okuma', 'Kendisine düşen onay taleplerini görür ve karar verir.'],
  ...['Temel kayıtları görüntüler, değişiklik yapamaz.', 'Bu şirketin kullanıcıları, rolleri, ana verisi, onay kuralları ve ayarları.'],
  ...['Adet', 'Çift', 'Saat', 'Gün', 'gün', 'Hafta', 'Ay', 'ay', 'Yıl', 'yıl', 'Kilometre', 'Koli', 'Ağırlık', 'Dönem', 'Uzunluk', 'Hacim', 'Alan', 'Zaman', 'Ambalaj'],
  ...['Peşin', '15 gün', '30 gün', '60 gün', '%50 peşin, %50 30 gün', 'Türkiye', 'Türkçe'],
  // İngilizcede de geçen sözcük: "No" (Hayır) kaynakta "No" (numara) olarak da vardır.
  'No',
])
const isData = (text: string) => DATA.has(text) || /^(KDV|Stopaj) %\d+/.test(text)
const decode = (text: string) => text.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
const left = (html: string) =>
  [...html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').matchAll(/>([^<>]+)<|(?:title|placeholder|aria-label|alt)="([^"]*)"/g)]
    .map((m) => decode(m[1] ?? m[2] ?? ''))
    .filter((text) => SOURCES.has(text) && !isData(text))

describe('dil desteği', () => {
  let harness: HttpHarness
  let companyId: string
  let admin: CookieClient

  beforeAll(async () => {
    harness = await startHttpApp({ installModules: MODULES, env: { RATE_LIMIT_PER_MINUTE: '100000' } })
    const setup = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ltd' },
      admin: { name: 'Admin User', email: ADMIN.email, password: ADMIN.password },
    })
    companyId = setup.companyId
    admin = harness.client()
    await admin.login(ADMIN.email, ADMIN.password)
  }, 60_000)
  afterAll(() => harness?.close())

  it('giriş ekranında dil seçilir; bilinmeyen dil yok sayılır', async () => {
    const guest = harness.client()
    expect((await guest.get('/')).text).toContain('<html lang="tr"')
    const chosen = await guest.post('/account/locale', { locale: 'en' })
    expect(chosen.status).toBe(303)
    const home = (await guest.get('/')).text
    expect(home).toContain('<html lang="en"')
    expect(left(home)).toEqual([])
    await guest.post('/account/locale', { locale: 'xx' })
    expect((await guest.get('/')).text).toContain('<html lang="en"')
  })

  it('kullanıcının seçimi hesabında kalır ve başka kullanıcıyı etkilemez', async () => {
    await admin.get('/')
    await admin.post('/account/locale', { locale: 'en' })
    const elsewhere = harness.client()
    await elsewhere.login(ADMIN.email, ADMIN.password)
    expect((await elsewhere.get('/')).text).toContain('<html lang="en"')
    const role = await harness.dispatch<{ id: string }>('base.create-role.v1', { name: 'Reader', permissions: ['base.company.read'] }, companyId)
    const user = await harness.dispatch<{ id: string }>('base.create-user.v1', { name: 'Second', email: 'b@acme.test', roleIds: [role.id] }, companyId)
    await harness.dispatch('base.set-user-password.v1', { id: user.id, password: 'Mavi-Deniz-Kalem-41' }, companyId)
    const other = harness.client()
    await other.login('b@acme.test', 'Mavi-Deniz-Kalem-41')
    expect((await other.get('/')).text).toContain('<html lang="tr"')
  })

  it('hata sayfası ve bildirim okuyanın dilindedir', async () => {
    const missing = await admin.get('/yok-boyle-sayfa')
    expect(missing.status).toBe(404)
    expect(missing.text).toContain('<html lang="en"')
    expect(left(missing.text)).toEqual([])
  })

  it('tarayıcı kataloğu yalnızca bilinen dilde ve kalıcı önbellekle verilir', async () => {
    const page = (await admin.get('/')).text
    const url = /src="(\/i18n\/en\.js\?v=\w+)"/.exec(page)?.[1]
    expect(url).toBeDefined()
    const file = await admin.get(url!)
    expect(file.headers.get('content-type')).toContain('text/javascript')
    expect(file.headers.get('cache-control')).toContain('immutable')
    expect(file.text).toMatch(/^globalThis\.__atlasI18n=\{/)
    for (const other of ['tr', 'xx', '..%2Fen']) expect((await admin.get(`/i18n/${other}.js`)).status, other).toBe(404)
  })

  it('API yanıtı Accept-Language ile seçilen dildedir', async () => {
    const ask = (language: string) => harness.client().request('GET', '/api/v1/me', { headers: { 'accept-language': language } })
    const [tr, en] = [await ask('tr'), await ask('en-US,en;q=0.9')]
    expect([tr.status, en.status]).toEqual([401, 401])
    expect(en.text).not.toBe(tr.text)
  })

  it('bütün modüllerin parametresiz ekranları İngilizce açılır', async () => {
    const paths = ['/', '/home/edit', '/account/settings', '/account/notifications', '/account/password', '/account/api-tokens', '/system/backups']
    for (const r of await harness.moduleRoutes()) if (r.method === 'GET' && !r.path.includes(':') && !/export|\.csv|\/api\//.test(r.path)) paths.push(r.path)
    expect(paths.length).toBeGreaterThan(300)
    const found: string[] = []
    const queue = [...new Set(paths)]
    const work = async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        const page = await admin.get(path)
        if (page.status >= 500) found.push(`${path}: ${page.status}`)
        if (/html/.test(page.headers.get('content-type') ?? '')) for (const text of new Set(left(page.text))) found.push(`${path}: ${text}`)
      }
    }
    await Promise.all([work(), work(), work(), work()])
    expect(found).toEqual([])
  }, 180_000)
})
