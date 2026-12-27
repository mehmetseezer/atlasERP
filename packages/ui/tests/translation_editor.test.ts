import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı JS'i; tip bildirimi yok
import { changedTexts, openTexts, shownTexts } from '../js/components/translation_editor.js'

const texts = () =>
  openTexts([
    { source: 'İşlem', target: '', suggested: 'Operation' },
    { source: 'Kod', target: 'Code' },
  ]) as Array<{ source: string; target: string }>

describe('çeviri ekranı', () => {
  it('kaynakta ve çeviride arar; yalnızca eksikleri listeler', () => {
    const names = (find: string, missing: boolean) => (shownTexts(texts(), find, missing) as Array<{ source: string }>).map((t) => t.source)
    expect(names('işlem', false)).toEqual(['İşlem'])
    expect(names('code', false)).toEqual(['Kod'])
    expect(names('', true)).toEqual(['İşlem'])
  })
  it('yazarken satır eksikler listesinden kaybolmaz', () => {
    const open = texts()
    open[0]!.target = 'O'
    expect(shownTexts(open, '', true)).toHaveLength(1)
  })
  it('yalnızca değişen çeviriler gönderilir', () => {
    const open = texts()
    expect(changedTexts([{ code: 'en', texts: open }])).toEqual({})
    open[0]!.target = ' Operation '
    expect(changedTexts([{ code: 'en', texts: open }, { code: 'de', texts: texts() }])).toEqual({ en: { İşlem: 'Operation' } })
  })
})
