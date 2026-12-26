import { describe, expect, it } from 'vitest'
import { readTours } from '../src/index.ts'

const step = { target: 'filter', title: 'Süzgeç', text: 'Burada süzersiniz.' }

describe('tanıtım turu tanımı', () => {
  it('okur, boşlukları kırpar, boş sayfayı düşürür', () => {
    expect(readTours({ module: ' Satış ', pages: { 'orders.index': { text: ' Siparişler ', steps: [step], auto: true }, 'orders.new': { text: '', steps: [] }, 'orders.show': { auto: false } } })).toEqual({
      module: 'Satış',
      pages: { 'orders.index': { text: 'Siparişler', steps: [step] }, 'orders.show': { auto: false } },
    })
    expect(readTours({})).toEqual({ pages: {} })
  })

  it.each([
    [{ pages: { 'orders.index': { steps: [{ ...step, target: '.ax-qf' }] } } }, 'orders.index, 1. adım: gösterilecek yer'],
    [{ pages: { 'orders.index': { steps: [{ ...step, target: 'text:' }] } } }, 'gösterilecek yer'],
    [{ pages: { 'orders.index': { steps: [{ ...step, title: ' ' }] } } }, 'başlığı boş olamaz'],
    [{ pages: { 'orders.index': { metin: 'x' } } }, 'bilinmeyen alan "metin"'],
    [{ pages: { '../x': { text: 'x' } } }, 'sayfası okunamadı'],
    [{ pages: { a: { steps: Array.from({ length: 13 }, () => step) } } }, 'en çok 12 adım'],
    [{ module: 'x'.repeat(601) }, 'en çok 600 karakter'],
    [[], 'okunamadı'],
  ])('bozuk tanımı reddeder %#', (value, message) => {
    expect(() => readTours(value)).toThrow(message)
  })
})
