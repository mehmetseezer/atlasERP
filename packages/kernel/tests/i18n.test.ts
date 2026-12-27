/** Çeviri çekirdeği (ADR-0064). */
import { afterEach, describe, expect, it } from 'vitest'
import { __, currentLocale, installTranslator, interpolate, sourceText, spellings, translated, translateStored } from '../src/index.ts'

let locale = 'tr'
const EN: Record<string, string> = { Taslak: 'Draft', '{n} kayıt': '{n} records', Kod: 'Code', '1 saat': '1 hour' }
const install = () =>
  installTranslator({
    locale: () => locale,
    lookup: (l, text) => (l === 'en' ? EN[text] : undefined),
    match: (l, text) => (l === 'en' ? /^(\d+) kayıt$/.exec(text)?.[1]?.concat(' records') : undefined),
  })
afterEach(() => {
  installTranslator(undefined)
  locale = 'tr'
})

describe('__', () => {
  it('çevirmen yokken ve kaynak dilde metnin kendisini döner', () => {
    expect(__('{n} kayıt', { n: 3 })).toBe('3 kayıt')
    expect(currentLocale()).toBe('tr')
    install()
    expect(__('Taslak')).toBe('Taslak')
  })
  it('isteğin dilinde çevirir; çevirisi olmayan metin kaynak dilde görünür', () => {
    install()
    locale = 'en'
    expect(__('{n} kayıt', { n: 3 })).toBe('3 records')
    expect(__('Çevrilmemiş')).toBe('Çevrilmemiş')
    expect(sourceText('Taslak')).toBe('Taslak')
  })
  it('değerin içindeki süslü parantez yeniden yorumlanmaz', () => {
    expect(interpolate('{a} ve {b}', { a: '{b}', b: 'x' })).toBe('{b} ve x')
    expect(interpolate('{yok}', {})).toBe('{yok}')
  })
})

describe('translated', () => {
  it('sabit her okunuşta o anki dildedir; anahtar ve kod değişmez', () => {
    install()
    const labels = translated({ draft: { text: 'Taslak', icon: 'ti ti-file' }, list: ['Kod'], unit: '1 saat' } as const)
    expect(labels.draft.text).toBe('Taslak')
    locale = 'en'
    expect([labels.draft.text, labels.draft.icon, labels.list[0], labels.unit]).toEqual(['Draft', 'ti ti-file', 'Code', '1 hour'])
    expect(Object.keys(labels)).toEqual(['draft', 'list', 'unit'])
    expect(JSON.parse(JSON.stringify(labels.draft))).toEqual({ text: 'Draft', icon: 'ti ti-file' })
  })
})

describe('saklanan metin', () => {
  it('okuyanın dilinde gösterilir; başlık iki dilde de tanınır', () => {
    install()
    expect(translateStored('5 kayıt')).toBe('5 kayıt')
    locale = 'en'
    expect(translateStored('Taslak')).toBe('Draft')
    expect(translateStored('5 kayıt')).toBe('5 records')
    expect(translateStored('Ali Veli')).toBe('Ali Veli')
    expect(spellings('Kod')).toEqual(['kod', 'code'])
  })
})
