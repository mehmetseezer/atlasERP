// Modül Kitapçığı PDF üretimi: out/kitap.html -> out/kitap.pdf (Playwright Chromium)
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

// Playwright repoda bağımlılık değil; genel kurulumdan (NODE_PATH) yüklenir.
const { chromium } = createRequire(import.meta.url)('playwright')

const here = fileURLToPath(new URL('.', import.meta.url))
const style = 'font-family:Liberation Sans,Arial,sans-serif;font-size:7.5pt;color:#7a8794;padding:0 18mm;width:100%'
const header = `<div style="${style};display:flex;justify-content:space-between"><span>ATLAS ERP · Modül Kitapçığı · v1.0</span><span>16.12.2026</span></div>`
const footer = `<div style="${style};text-align:right"><span class="pageNumber"></span> / <span class="totalPages"></span></div>`

const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto('file://' + resolve(here, 'out/kitap.html'), { waitUntil: 'networkidle' })
await page.evaluate('document.fonts.ready')
await page.pdf({
  path: resolve(here, 'out/kitap.pdf'),
  format: 'A4',
  printBackground: true,
  displayHeaderFooter: true,
  headerTemplate: header,
  footerTemplate: footer,
  margin: { top: '22mm', bottom: '20mm', left: '18mm', right: '18mm' },
})
await browser.close()
