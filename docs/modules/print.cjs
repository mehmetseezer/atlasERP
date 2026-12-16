const { chromium } = require('playwright')
;(async () => {
  const b = await chromium.launch(); const p = await b.newPage()
  await p.goto('file://' + require('path').resolve(__dirname, 'out/kitap.html') + '', { waitUntil: 'networkidle' })
  await p.evaluate(() => document.fonts.ready)
  const hdr = `<div style="width:100%;font-family:Liberation Sans,Arial,sans-serif;font-size:7.5pt;color:#7a8794;padding:0 18mm;display:flex;justify-content:space-between"><span>ATLAS ERP · Modül Kitapçığı · v1.0</span><span>16.12.2026</span></div>`
  const ftr = `<div style="width:100%;font-family:Liberation Sans,Arial,sans-serif;font-size:7.5pt;color:#7a8794;padding:0 18mm;text-align:right"><span class="pageNumber"></span> / <span class="totalPages"></span></div>`
  await p.pdf({ path: '' + require('path').resolve(__dirname, 'out/kitap.pdf') + '', format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: hdr, footerTemplate: ftr, margin: { top: '22mm', bottom: '20mm', left: '18mm', right: '18mm' } })
  await b.close()
})()
