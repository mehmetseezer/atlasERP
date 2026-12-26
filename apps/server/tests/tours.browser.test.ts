/** Sayfa tanıtım turu gerçek tarayıcıda (ADR-0062). Tarayıcı seçimi: support/browser.ts */
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'
import { launch } from './support/browser.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const browser = await launch()

describe.skipIf(!browser)('sayfa tanıtım turu · tarayıcı', () => {
  let harness: HttpHarness
  let page: Page

  beforeAll(async () => {
    process.chdir(fileURLToPath(new URL('../', import.meta.url)))
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product', 'sales', 'crm'], env: { RATE_LIMIT_PER_MINUTE: '5000' } })
    const { companyId } = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', ...ADMIN },
    })
    await harness.dispatch('crm.create-lead.v1', { title: 'Aday', companyName: 'Deniz' }, companyId)
    page = await browser!.newPage({ viewport: { width: 1300, height: 800 }, baseURL: harness.baseUrl })
    page.setDefaultTimeout(15_000)
    await page.goto('/')
    await page.fill('input[name=email]', ADMIN.email)
    await page.fill('input[name=password]', ADMIN.password)
    await page.press('input[name=password]', 'Enter')
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await harness?.close()
  })

  const card = () => page.locator('.ax-tour__card')
  const title = () => page.locator('.ax-tour__title').innerText()
  const visit = async (path: string) => {
    await page.evaluate(`Turbo.visit('${path}')`)
    await page.waitForURL(`**${path}`)
  }
  /** Turun başlayacağı süre geçer. */
  const settle = () => page.waitForTimeout(1500)
  /** Turu sonuna kadar gezer, başlıkları döner. */
  const walk = async () => {
    const titles: string[] = []
    for (;;) {
      titles.push(await title())
      const next = page.locator('.ax-tour__foot .ax-btn--primary')
      const last = (await next.innerText()) === 'Bitir'
      await next.click()
      if (last) return titles
    }
  }

  it('ilk girişte ana sayfayı anlatır; klavyeyle gezilir, odak kartta kalır, Esc kapatır', async () => {
    await card().waitFor()
    expect(await title()).toBe('Ana sayfa')
    await page.keyboard.press('ArrowRight')
    expect(await title()).toBe('Sayfayı kendinize göre kurun')
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
    expect(await card().evaluate((el) => el.matches(':focus-within'))).toBe(true)
    await page.keyboard.press('Escape')
    expect(await card().count()).toBe(0)
  }, 60_000)

  it('yeni modülde modülü ve listeyi anlatır, vurgu öğenin üstündedir; ikinci açılışta başlamaz', async () => {
    await visit('/crm/leads')
    await card().waitFor()
    const next = page.locator('.ax-tour__foot .ax-btn--primary')
    expect(await title()).toBe('Müşteri ilişkileri')
    await next.click()
    expect(await title()).toBe('Adaylar')
    await next.click()
    expect(await title()).toBe('Yeni kayıt')
    await page.waitForTimeout(500)
    const hole = (await page.locator('.ax-tour__hole').boundingBox())!
    const target = (await page.locator('#main-content .ax-apane__cmds a.ax-btn--primary').boundingBox())!
    expect(Math.abs(hole.x + hole.width / 2 - (target.x + target.width / 2))).toBeLessThan(2)
    expect(Math.abs(hole.y + hole.height / 2 - (target.y + target.height / 2))).toBeLessThan(2)
    await walk()
    await page.reload()
    await settle()
    expect(await card().count()).toBe(0)
  }, 60_000)

  it('soru işareti ve #tour bağlantısı sayfayı yeniden anlatır', async () => {
    await page.click('[data-tour="help"]')
    expect(await walk()).toEqual(expect.arrayContaining(['Adaylar', 'Yeni kayıt', 'Hızlı süzgeç', 'Görünümler']))
    await page.goto('/crm/campaigns#tour')
    await card().waitFor()
    expect(await title()).toBe('Kampanyalar')
    expect(new URL(page.url()).hash).toBe('')
  }, 60_000)

  it('sayfa değişince kapanır; geri gelinen sayfada görülen adım yinelenmez', async () => {
    await visit('/crm/opportunities')
    await expect.poll(() => title().catch(() => ''), { timeout: 10_000 }).toBe('Fırsatlar')
    await visit('/crm/sources')
    await expect.poll(() => title().catch(() => ''), { timeout: 10_000 }).toBe('Kaynaklar')
    await page.keyboard.press('Escape')
    await page.goBack()
    await page.waitForURL('**/crm/opportunities')
    await settle()
    expect(await card().count()).toBe(0)
  }, 60_000)

  it('kullanıcı işe başladıysa başlamaz; ilk karttan kalıcı olarak kapatılır', async () => {
    await visit('/crm/stages')
    await page.click('#main-content h1')
    await settle()
    expect(await card().count()).toBe(0)
    await visit('/crm/lost-reasons')
    const saved = page.waitForResponse('**/tours/auto')
    await page.locator('.ax-tour__off').click()
    expect((await saved).status()).toBe(204)
    await page.goto('/sales/orders')
    await settle()
    expect(await card().count()).toBe(0)
  }, 60_000)
})
