import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı betiği; tip tanımı yok
import { anchorStyle } from '../js/lib/anchor.js'

const viewport = { width: 1200, height: 800 }
const box = (top: number) => ({ top, bottom: top + 40 })

describe('açılır panel konumu', () => {
  it('altta yer varken kutunun hemen altında durur', () => {
    expect(anchorStyle(box(100), viewport, 288)).toContain('top:144px;max-height:648px')
  })

  it('altta yer yokken alt kenarı kutunun üstüne sabitlenir; liste kısalsa da boşluk kalmaz', () => {
    const style = anchorStyle(box(700), viewport, 288)
    expect(style).toContain('bottom:104px')
    expect(style).not.toMatch(/;top:/)
  })

  it('iki tarafa da sığmazsa geniş tarafta açılır ve ekrandan taşmaz', () => {
    expect(anchorStyle(box(120), { width: 1200, height: 400 }, 288)).toContain('top:164px;max-height:228px')
  })

  it.each(['select', 'datepicker'])('%s iç kaydırma alanlarını da dinler (scroll olayı kabarcıklanmaz)', (name) => {
    const view = readFileSync(new URL(`../views/components/${name}.edge`, import.meta.url), 'utf8')
    expect(view).toContain('x-on:scroll.window.capture="reposition()"')
  })
})
