/**
 * Turbo davranışı gerçek tarayıcıda (ADR-0061): paylaşılan canlı bağlantı, yerinde yenileme, kaydırma konumu.
 *
 * Bilgisayardaki Chrome ya da Edge kullanılır; ikisi de yoksa testler atlanır (CI'da atlanmaz, hata verir).
 * Başka bir Chromium için ATLAS_TEST_BROWSER çalıştırılabilir dosyanın yolunu alır.
 */
import { fileURLToPath } from 'node:url'
import type { BrowserContext, Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'
import { launch } from './support/browser.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }

const browser = await launch()

describe.skipIf(!browser)('Turbo · tarayıcı', () => {
  let harness: HttpHarness
  let companyId: string
  let customerId: string
  let variantId: string
  const orders: Array<{ id: string; version: number }> = []

  const run = <T>(name: string, input: unknown) => harness.dispatch<T>(name, input, companyId)
  const createOrder = async (price: string) => {
    const order = await run<{ id: string; version: number }>('sales.create-order.v1', {
      customerId,
      currencyCode: 'TRY',
      lines: [{ variantId, qty: '1', unitPrice: price }],
    })
    orders.push(order)
    return order
  }
  const confirm = (order: { id: string; version: number }) => run('sales.confirm-order.v1', { id: order.id, version: order.version })

  beforeAll(async () => {
    // Vite ayarını (Tailwind) çalışma dizininde arar; onsuz sayfa biçimsiz çizilir ve hiçbir yer kaymaz.
    process.chdir(fileURLToPath(new URL('../', import.meta.url)))
    harness = await startHttpApp({
      installModules: ['base', 'contacts', 'product', 'sales'],
      env: { RATE_LIMIT_PER_MINUTE: '5000', ATLAS_REALTIME_POLL_MS: '200' },
    })
    companyId = (
      await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
        company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
        admin: { name: 'Sistem Yöneticisi', ...ADMIN },
      })
    ).companyId
    const taxes = await harness.query<Array<{ id: string; type: string; scope: string; isActive: boolean }>>('base.list-taxes.v1', {}, companyId)
    const vat = taxes.find((t) => t.type === 'vat' && t.isActive && t.scope !== 'purchase')!
    const group = await run<{ id: string }>('product.create-tax-group.v1', { code: 'KDV', name: 'KDV', saleTaxIds: [vat.id], purchaseTaxIds: [] })
    const product = await run<{ id: string; version: number; variants: Array<{ id: string }> }>('product.create-product.v1', {
      code: 'KURULUM',
      name: 'Kurulum',
      type: 'service',
      uomCode: 'C62',
      taxGroupId: group.id,
    })
    await run('product.change-lifecycle.v1', { id: product.id, version: product.version, to: 'active' })
    variantId = product.variants[0]!.id
    customerId = (
      await run<{ id: string }>('contacts.create-partner.v1', {
        kind: 'company',
        name: 'Export GmbH',
        countryCode: 'DE',
        foreignTaxId: 'DE123456789',
        roles: ['customer'],
      })
    ).id
    for (let i = 0; i < 25; i++) await createOrder(String(100 + i))
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await harness?.close()
  })

  async function signIn(prepare?: (context: BrowserContext) => Promise<void>): Promise<Page> {
    const context = await browser!.newContext({ viewport: { width: 1300, height: 560 }, baseURL: harness.baseUrl })
    await prepare?.(context)
    const page = await context.newPage()
    await page.goto('/')
    await page.fill('input[name=email]', ADMIN.email)
    await page.fill('input[name=password]', ADMIN.password)
    await page.press('input[name=password]', 'Enter')
    await page.waitForSelector('#app-sidebar')
    // Tanıtım turu ekranı kaplar; kendi testi tours.browser.test.ts içindedir.
    const _csrf = (await page.locator('meta[name="csrf-token"]').getAttribute('content'))!
    const response = await page.request.post('/tours/seen', { form: { _csrf } })
    expect(response.status()).toBe(204)
    return page
  }

  /** Sayfa baştan yüklenirse bu işaret kaybolur. */
  const mark = (page: Page) => page.evaluate('window.sameDocument = true')
  const marked = (page: Page) => page.evaluate<boolean>('window.sameDocument === true')
  const scroll = (page: Page, selector: string, top?: number) =>
    page.locator(selector).evaluate((el, to) => {
      if (to !== undefined) el.scrollTop = to
      return Math.round(el.scrollTop)
    }, top)
  const refresh = (page: Page) => page.evaluate(`Turbo.renderStreamMessage('<turbo-stream action="refresh"></turbo-stream>')`)
  const row = (page: Page, id: string) => page.locator('#main-content tbody tr', { has: page.locator(`a[href*="${id}"]`) })
  /** Canlı bağlantı kurulana dek bekler: olaylardan biri listeye yansıyana kadar sipariş onaylanır. */
  async function live(page: Page) {
    const sent: string[] = []
    await expect
      .poll(
        async () => {
          for (const id of sent) if (await row(page, id).count()) return true
          const order = await createOrder('1')
          await confirm(order)
          sent.push(order.id)
          return false
        },
        { timeout: 20_000, interval: 1500 }
      )
      .toBe(true)
  }

  async function openTabs(first: Page, count: number): Promise<Page[]> {
    const pages: Page[] = []
    for (let i = 0; i < count; i++) {
      const page = await first.context().newPage()
      await page.goto('/sales/orders', { timeout: 10_000 })
      pages.push(page)
    }
    return pages
  }

  it('8 sekme açıkken yeni sayfa açılır; canlı bağlantı tektir ve olay bütün sekmelere ulaşır', async () => {
    const first = await signIn()
    const pages = await openTabs(first, 8)
    await live(pages[0]!)
    const order = await createOrder('2')
    await confirm(order)
    for (const page of [pages[0]!, pages[7]!]) await expect.poll(() => row(page, order.id).count(), { timeout: 10_000 }).toBe(1)
    await pages[3]!.goto('/sales/quotations', { timeout: 10_000 })
    await first.context().close()
  }, 90_000)

  it('SharedWorker olmayan tarayıcıda sekmelerden biri bağlantıyı tutar; o kapanınca başkası devralır', async () => {
    const first = await signIn(async (context) => void (await context.addInitScript('delete window.SharedWorker')))
    const pages = await openTabs(first, 7)
    await live(pages[6]!)
    await first.close()
    await live(pages[6]!)
    await pages[6]!.context().close()
  }, 90_000)

  it('canlı yenileme kaydırmayı, yazılanı, sıralamayı ve odağı korur; yalnızca değişen satır güncellenir', async () => {
    const page = await signIn()
    await page.goto('/sales/orders')
    await live(page)
    await page.locator('.fluent-th-btn', { hasText: 'Genel toplam' }).click()
    await page.getByRole('button', { name: 'Büyükten küçüğe' }).click()
    await page.keyboard.press('Escape')
    const search = page.locator('#main-content input[name=q]')
    await search.fill('yarım kalan')
    await mark(page)
    const top = await scroll(page, '#main-content', 400)
    expect(top).toBeGreaterThan(100)
    const target = orders[20]!
    const before = await row(page, target.id).elementHandle()
    await confirm(target)
    await expect.poll(() => row(page, target.id).innerText(), { timeout: 10_000 }).toContain('Onaylı')
    expect(await scroll(page, '#main-content')).toBe(top)
    expect(await search.inputValue()).toBe('yarım kalan')
    expect(await search.evaluate((el) => el.matches(':focus'))).toBe(true)
    expect(await marked(page)).toBe(true)
    expect(await before!.evaluate((el) => el.isConnected)).toBe(true)
    const cells = await page.locator('#main-content tbody tr td:nth-child(5)').allInnerTexts()
    const totals = cells.map((text) => Number(text.replace(/[^\d,]/g, '').replace(',', '.')))
    expect(totals).toEqual([...totals].sort((a, b) => b - a))
    expect(await page.locator('.fluent-th-btn').count()).toBeGreaterThan(3)
    await page.context().close()
  }, 60_000)

  it('kaydedilmemiş form canlı yenilemede değişmez; temiz sayfa yan paneli yeniden kurmadan güncellenir', async () => {
    const page = await signIn()
    const [edited, clean] = [orders[10]!, orders[11]!]
    await page.goto(`/sales/orders/${edited.id}`)
    await page.locator('#header-form').getByRole('button', { name: /^Genel/ }).click()
    const field = page.locator('#customerPoNo')
    await field.fill('kaydedilmedi')
    const version = page.locator('#header-form input[name=version]')
    const before = await version.inputValue()
    await confirm(edited)
    await refresh(page)
    await page.waitForTimeout(2500)
    expect(await field.inputValue()).toBe('kaydedilmedi')
    expect(await version.inputValue()).toBe(before)

    const other = await page.context().newPage()
    await other.goto(`/sales/orders/${clean.id}`)
    await mark(other)
    await confirm(clean)
    await refresh(other)
    await expect.poll(() => other.locator('#main-content').innerText(), { timeout: 10_000 }).toContain('Onaylı')
    expect(await marked(other)).toBe(true)
    // Kayıt bilgisi görününce yüklenir (loading="lazy"); müşteri özeti onu ekranın altına iter.
    await other.locator('turbo-frame#record-info').scrollIntoViewIfNeeded()
    await expect.poll(() => other.locator('turbo-frame#record-info').innerText()).not.toBe('Yükleniyor…')
    await page.context().close()
  }, 60_000)

  it('geri dönünce liste kaldığı yerden açılır; kenar menü yerini ve kapalı bölümünü korur', async () => {
    const page = await signIn()
    await page.goto('/sales/orders')
    await mark(page)
    const nav = '#app-sidebar nav'
    const section = page.locator(`${nav} button[aria-expanded]:visible`).last()
    const name = (await section.innerText()).trim()
    await section.click()
    const menuTop = await scroll(page, nav, 90)
    const top = await scroll(page, '#main-content', 500)
    expect(Math.min(menuTop, top)).toBeGreaterThan(40)
    await page.locator('#main-content tbody tr a').nth(15).dispatchEvent('click')
    await page.waitForURL(/\/sales\/orders\/\w+/)
    await page.waitForSelector('#header-form')
    expect(await scroll(page, '#main-content')).toBe(0)
    await expect.poll(() => scroll(page, nav)).toBe(menuTop)
    expect(await page.locator(`${nav} button[aria-expanded]`, { hasText: name }).getAttribute('aria-expanded')).toBe('false')
    await page.goBack()
    await expect.poll(() => scroll(page, '#main-content')).toBe(top)
    expect(await scroll(page, nav)).toBe(menuTop)
    expect(await marked(page)).toBe(true)
    await page.reload()
    await expect.poll(() => scroll(page, '#main-content')).toBe(top)
    await page.context().close()
  }, 60_000)

  it('kayıt sayfayı baştan yüklemez, yerini korur; "geri" listeye döner', async () => {
    const page = await signIn()
    await page.goto('/sales/orders')
    await mark(page)
    await page.locator(`#main-content a[href*="${orders[5]!.id}"]`).first().click()
    await page.waitForSelector('#header-form')
    for (const value of ['PO-1', 'PO-2']) {
      await page.locator('#header-form').getByRole('button', { name: /^Genel/ }).click()
      await page.locator('#customerPoNo').fill(value)
      const top = await scroll(page, '#main-content', 60)
      expect(top).toBeGreaterThan(20)
      const form = await page.locator('#header-form').elementHandle()
      await page.keyboard.press('Control+s')
      await expect.poll(() => form!.evaluate((el) => el.isConnected)).toBe(false)
      await expect.poll(() => page.evaluate('location.search')).toBe('')
      await expect.poll(() => scroll(page, '#main-content')).toBe(top)
      expect(await page.locator('#customerPoNo').inputValue()).toBe(value)
    }
    expect(await marked(page)).toBe(true)
    await page.goBack()
    await page.waitForURL(/\/sales\/orders$/)
    expect(await marked(page)).toBe(true)
    await page.context().close()
  }, 60_000)

  it('hatalı form aynı sayfada hatasını gösterir; düzeltilince kaydedilir', async () => {
    const page = await signIn()
    await page.goto('/product/categories/new')
    await mark(page)
    await page.locator('#category-form').evaluate((form) => form.setAttribute('novalidate', ''))
    await page.locator('button[form=category-form]').first().click()
    const invalid = page.locator('#category-form [aria-invalid=true]').first()
    await invalid.waitFor()
    await expect.poll(() => invalid.evaluate((el) => el.matches(':focus'))).toBe(true)
    expect(new URL(page.url()).pathname).toBe('/product/categories/new')
    expect(await marked(page)).toBe(true)
    for (const field of await page.locator('#category-form input[type=text]:visible').all()) await field.fill('ELEKTRONIK')
    await page.locator('button[form=category-form]').first().click()
    await page.waitForURL((url) => !url.pathname.endsWith('/new'))
    expect(await marked(page)).toBe(true)
    await page.context().close()
  }, 60_000)
})
