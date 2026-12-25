import { describe, expect, it } from 'vitest'
import { checkCss, checkJs, pageModule, scopedCss } from '../src/page-code.ts'

describe('öğenin CSS ve JS kodu', () => {
  it('yazımı bozuk ya da sayfaya taşan CSS reddedilir', () => {
    const bad = (css: string) => {
      try {
        checkCss('ozet CSS', css)
      } catch (error) {
        return (error as Error).message
      }
      return ''
    }
    expect(bad('color: red } body { display: none')).toContain('fazladan "}"')
    expect(bad('h2 { color: red')).toContain('kapanmamış')
    expect(bad('/* not')).toContain('yorum')
    expect(bad('content: "a')).toContain('tırnak')
    expect(bad('@import url("/a.css");')).toContain('@import')
    expect(bad('POSITION : fixed')).toContain('fixed')
    expect(bad('</style><script>')).toContain('</')
    // Metin ve yorum içindeki ayraç yapıyı bozmaz.
    expect(bad('/* } */ &::after { content: "}"; } h2 { color: red }')).toBe('')
  })

  it('JS çalıştırılmadan derlenir; gövde kendi başına geçerli olmalıdır', () => {
    expect(() => checkJs('ozet JS', 'await fetch("/x", { signal }); globalThis.CALISTI = 1')).not.toThrow()
    expect('CALISTI' in globalThis).toBe(false)
    expect(() => checkJs('ozet JS', 'const x =')).toThrow('ozet JS')
    expect(() => checkJs('ozet JS', '}, "baska": () => {')).toThrow('yazım hatası')
  })

  it('CSS öğenin kapsamına, JS öğe adıyla modüle yazılır', async () => {
    const items = [{ name: 'ozet', css: 'color: red;', js: 'el.push(1) // son' }, { name: 'liste', css: 'h2 { margin: 0 }' }]
    expect(scopedCss('servis.overview', items)).toContain('@scope ([data-page="servis.overview"] [data-el="ozet"]) {\n  :scope {\n    color: red;\n  }\n}')
    const { default: scripts } = (await import(`data:text/javascript,${encodeURIComponent(pageModule(items))}`)) as { default: Record<string, (el: number[]) => Promise<void>> }
    const el: number[] = []
    await scripts.ozet!(el)
    expect([Object.keys(scripts), el]).toEqual([['ozet'], [1]])
  })
})
