import { fileURLToPath } from 'node:url'
import { Edge } from 'edge.js'
import { describe, expect, it } from 'vitest'

const edge = Edge.create()
edge.mount('ui', fileURLToPath(new URL('../views', import.meta.url)))

const list = (id: string, count: number) => ({ id, label: id, count, heads: [{ text: 'No' }], rows: count ? [{ href: `/${id}/1`, cells: ['K-1'] }] : [], more: `/${id}`, empty: 'Kayıt yok.' })

describe('çalışma alanı', () => {
  it('kaydı olan ilk sekme açık gelir', async () => {
    const html = await edge.renderRaw("@!component('ui::components/workspace', { title: 'Satın alma', lists })", { lists: [list('late', 0), list('open', 4)] })
    expect(html).toContain('<h1 class="ax-apane__title">Satın alma</h1>')
    expect(html).toMatch(/data-list="late"[^>]*x-cloak/)
    expect(html).not.toMatch(/data-list="open"[^>]*x-cloak/)
    expect(html).toContain('Tümünü gör (4)')
  })
})

describe('parametre sayfası', () => {
  it('hatalı alanın bölümü açık gelir', async () => {
    const html = await edge.renderRaw(
      "@component('ui::components/parameters', { sections, errors: { b: 'Zorunlu' } })\n@slot('s1')\nBir\n@end\n@slot('s2')\nİki\n@end\n@end",
      { sections: [{ id: 's1', title: 'Birinci', fields: ['a'] }, { id: 's2', title: 'İkinci', fields: ['b'] }] }
    )
    expect(html).toMatch(/data-section="s1"[^>]*x-cloak/)
    expect(html).not.toMatch(/data-section="s2"[^>]*x-cloak/)
  })
})

describe('işlem bölmesi', () => {
  const pane = (props: string) => edge.renderRaw(`@!component('ui::components/action_pane', ${props})`)

  it('tek ve bağlantısız sekmeyi çizmez, birden çok sekmeyi çizer', async () => {
    expect(await pane("{ tabs: [{ label: 'Ayarlar', active: true }] }")).toContain('ax-apane--bare')
    expect(await pane("{ tabs: [{ label: 'Kart', active: true }, { label: 'Yetkiler', href: '/y' }] }")).toContain('ax-apane__tabs')
  })

  it('kaydet komutunu işaretler', async () => {
    expect(await pane("{ groups: [{ items: [{ text: 'Kaydet', icon: 'ti ti-device-floppy', type: 'submit', form: 'f' }] }] }")).toContain('data-atlas-save')
  })
})
