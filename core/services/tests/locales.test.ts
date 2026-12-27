/** Çeviri katalogları (ADR-0064): öncelik, kalıptan geri bulma, dil listesi. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TranslationCatalog } from '../src/index.ts'

describe('TranslationCatalog', () => {
  it('ilk eklenen kaynak (platform) önceliklidir; boş çeviri yok sayılır; modül kapanınca metinleri gider', () => {
    const c = new TranslationCatalog()
    c.add('platform', 'en', { Kaydet: 'Save', Sil: '' })
    c.add('sales', 'en', { Kaydet: 'Store', Sil: 'Delete', Teklif: 'Quotation' })
    c.add('sales', 'de', { Teklif: 'Angebot' })
    expect([c.lookup('en', 'Kaydet'), c.lookup('en', 'Sil'), c.lookup('de', 'Teklif')]).toEqual(['Save', 'Delete', 'Angebot'])
    expect(c.locales()).toEqual(['tr', 'de', 'en'])
    c.removeOwner('sales')
    expect(c.lookup('en', 'Teklif')).toBeUndefined()
  })
  it('değerleri konmuş metni kalıbından bulur; içteki metin de çevrilir', () => {
    const c = new TranslationCatalog()
    c.add('platform', 'en', { 'Onayınız bekleniyor: {title}': 'Your approval is needed: {title}', 'Satış siparişi {number}': 'Sales order {number}', '{a} {b}': '{b} {a}' })
    expect(c.match('en', 'Onayınız bekleniyor: Satış siparişi SO-1')).toBe('Your approval is needed: Sales order SO-1')
    expect(c.match('en', 'Ali Veli')).toBeUndefined()
  })
  it('bozuk katalog hangi dosyada olduğunu söyler', () => {
    const dir = mkdtempSync(join(tmpdir(), 'atlas-katalog-'))
    try {
      writeFileSync(join(dir, 'en.json'), '{')
      expect(() => new TranslationCatalog().load('sales', dir)).toThrow(/sales: i18n\/en\.json/)
      writeFileSync(join(dir, 'en.json'), '{"Kod": 1}')
      expect(() => new TranslationCatalog().load('sales', dir)).toThrow(/"Kod"/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
