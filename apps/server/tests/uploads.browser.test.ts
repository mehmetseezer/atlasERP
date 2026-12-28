/** Dosya yükleme alanı gerçek tarayıcıda (ADR-0066): sürükle bırak, seçilince yükleme, boyut uyarısı. Tarayıcı seçimi: support/browser.ts */
import sharp from 'sharp'
import { fileURLToPath } from 'node:url'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startHttpApp, type HttpHarness } from './http-harness.ts'
import { launch } from './support/browser.ts'

const ADMIN = { email: 'admin@acme.test', password: 'Yonetici-Parola-1' }
const browser = await launch()

const picture = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } }).jpeg().toBuffer()

describe.skipIf(!browser)('dosya yükleme · tarayıcı', () => {
  let harness: HttpHarness
  let page: Page
  let productId = ''

  /** Dosyayı işletim sisteminden sürüklenmiş gibi alana bırakır. */
  const drop = (selector: string, files: Array<{ name: string; type: string; data: Buffer }>) =>
    page.locator(selector).evaluate((zone, list) => {
      const { DataTransfer, DragEvent } = globalThis as unknown as {
        DataTransfer: new () => { items: { add(file: File): void } }
        DragEvent: new (type: string, init: object) => Event
      }
      const dataTransfer = new DataTransfer()
      for (const f of list) dataTransfer.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type }))
      zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
    }, files.map((f) => ({ ...f, data: f.data.toString('base64') })))

  beforeAll(async () => {
    process.chdir(fileURLToPath(new URL('../', import.meta.url)))
    harness = await startHttpApp({ installModules: ['base', 'contacts', 'product'], env: { RATE_LIMIT_PER_MINUTE: '5000', ATLAS_UPLOAD_MAX_MB: '2' } })
    const { companyId } = await harness.dispatch<{ companyId: string }>('base.setup-installation.v1', {
      company: { code: 'ACME', legalName: 'Acme Ticaret A.Ş.' },
      admin: { name: 'Sistem Yöneticisi', ...ADMIN },
    })
    productId = (await harness.dispatch<{ id: string }>('product.create-product.v1', { code: 'RAF-01', name: 'Çelik raf', type: 'stockable', uomCode: 'C62' }, companyId)).id
    page = await browser!.newPage({ viewport: { width: 1440, height: 900 } })
    await page.goto(harness.baseUrl)
    await page.fill('input[name="email"]', ADMIN.email)
    await page.fill('input[name="password"]', ADMIN.password)
    await page.click('button[type="submit"]')
    await page.waitForSelector('.ax-header__me')
  }, 120_000)
  afterAll(async () => {
    await browser?.close()
    await harness?.close()
  })

  it('ürün görselleri sürüklenip bırakılınca yüklenir ve listede görünür', async () => {
    await page.goto(`${harness.baseUrl}/product/products/${productId}`)
    await page.getByRole('button', { name: /Görseller/ }).click()
    await drop('.ax-drop__zone[for="image"]', [
      { name: 'on.jpg', type: 'image/jpeg', data: await picture(1200, 900, '#2266aa') },
      { name: 'not.txt', type: 'text/plain', data: Buffer.from('x') },
      { name: 'arka.jpg', type: 'image/jpeg', data: await picture(900, 1200, '#aa6622') },
    ])
    await page.waitForURL(/saved=images/)
    expect(await page.locator('img[alt^="Çelik raf görseli"]').count()).toBe(2)
    await page.goto(`${harness.baseUrl}/product/products`)
    const cover = page.locator('td .ax-thumb img')
    await expect.poll(() => cover.evaluate((img) => (img as unknown as { naturalWidth: number }).naturalWidth)).toBe(320)
  }, 60_000)

  it('ekler panelinde birden çok dosya seçilir; sınırı aşan dosya gönderilmeden bildirilir', async () => {
    await page.goto(`${harness.baseUrl}/product/products/${productId}?panel=files`)
    const input = page.locator('#record-file')
    await input.setInputFiles({ name: 'buyuk.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(3 * 1024 * 1024) })
    expect(await page.locator('#record-file-error').textContent()).toBe('buyuk.pdf çok büyük (en fazla 2 MB).')
    await input.setInputFiles([
      { name: 'teknik-foy.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') },
      { name: 'montaj.jpg', mimeType: 'image/jpeg', buffer: await picture(800, 600, '#339966') },
    ])
    await page.getByRole('link', { name: 'teknik-foy.pdf', exact: true }).waitFor()
    await expect.poll(() => page.locator('#record-files .ax-thumb img').count()).toBe(1)
  }, 60_000)

  it('profil resmi yüklenince üst çubukta görünür, kaldırılınca baş harfler döner', async () => {
    await page.goto(`${harness.baseUrl}/account/settings`)
    await page.locator('#photo').setInputFiles({ name: 'ben.jpg', mimeType: 'image/jpeg', buffer: await picture(1000, 700, '#8844aa') })
    await page.waitForURL(/saved=1/)
    await page.locator('.ax-header__me img').waitFor()
    await page.getByRole('button', { name: 'Resmi kaldır' }).click()
    await expect.poll(() => page.locator('.ax-header__me').textContent().then((t) => t!.trim())).toBe('SY')
  }, 60_000)
})
