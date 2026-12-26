/** Module builder · kayıt tasarımı: başlık alanı, liste, birlikte benzersiz alanlar, bölüm, açıklama ve metin biçimi. */
import { describe, expect, it } from 'vitest'
import { formSections } from '../templates/entity/index.ts'
import { checkDefinition, readDefinition, type EntityDefinition } from '../src/definition.ts'
import type { FieldInput } from '../src/fields.ts'
import { lowerFirst } from '../src/naming.ts'

const FIELDS: FieldInput[] = [
  { name: 'code', type: 'code', required: true },
  { name: 'name', type: 'text', required: true },
  { name: 'startsOn', type: 'date' },
  { name: 'price', type: 'money' },
  { name: 'note', type: 'textarea' },
  { name: 'cost', type: 'money', permission: 'cost' },
  { name: 'reason', type: 'text', readOnly: true },
]
const check = (over: Partial<EntityDefinition>, fields: FieldInput[] = []) =>
  checkDefinition(readDefinition(JSON.stringify({ version: 1, name: 'visit', fields: [...FIELDS, ...fields], ...over })))

describe('birlikte benzersiz alanlar', () => {
  const unique = (...fields: string[]) => check({ unique: [{ fields }] })
  it('metin, tarih, seçim, bağlantı ve tam sayı seçilebilir', () => {
    expect(() => unique('name', 'startsOn')).not.toThrow()
  })
  it('işe yaramayacak kuralı nedeniyle reddeder', () => {
    expect(() => unique()).toThrow(/arasında alan seçin/)
    expect(() => unique('yok')).toThrow(/"yok" alanı yok/)
    expect(() => unique('name', 'name')).toThrow(/iki kez/)
    expect(() => unique('code', 'name')).toThrow(/zaten tek başına/)
    expect(() => unique('price')).toThrow(/kullanılamaz/)
    expect(() => unique('reason')).toThrow(/salt okunur/)
    expect(() => unique('cost')).toThrow()
    expect(() => check({ unique: [{ fields: ['name', 'startsOn'] }, { fields: ['startsOn', 'name'] }] })).toThrow(/iki kez/)
  })
})

describe('liste ve başlık', () => {
  it('sütun ve sıra seçilir; listede çalışmayacak alan reddedilir', () => {
    expect(() => check({ list: { columns: ['startsOn', 'name', 'price'], sort: { field: 'startsOn', desc: true } } })).not.toThrow()
    expect(() => check({ list: { sort: { field: 'updatedAt' } } })).not.toThrow()
    expect(() => check({ list: { columns: ['note'] } })).toThrow(/uzun metin/)
    expect(() => check({ list: { columns: ['cost'] } })).toThrow(/izne bağlı olmayan/)
    expect(() => check({ list: { sort: { field: 'price' } } })).toThrow(/sıralanmaz/)
    expect(() => check({ list: { sutunlar: [] } as never })).toThrow(/bilinmeyen anahtar/)
  })
  it('başlık her kayıtta dolu olabilecek bir metin, kod ya da numaradır', () => {
    expect(() => check({ title: 'code' })).not.toThrow()
    expect(() => check({ title: 'startsOn' })).toThrow(/metin, kod ya da belge numarası/)
    const hidden: FieldInput[] = [{ name: 'vip', type: 'bool' }, { name: 'alias', type: 'text', showWhen: { field: 'vip', values: ['true'] } }]
    expect(() => check({ title: 'alias' }, hidden)).toThrow(/koşullu/)
  })
})

describe('alan görünümü', () => {
  it('biçim yalnızca metin alanındadır; satırda bölüm ve açıklama yoktur', () => {
    expect(check({}, [{ name: 'email', type: 'text', format: 'email' }]).fields.at(-1)).toMatchObject({ format: 'email' })
    expect(() => check({}, [{ name: 'email', type: 'text', format: 'posta' }])).toThrow()
    expect(check({}, [{ name: 'qty', type: 'int', format: 'email' }]).fields.at(-1)).not.toHaveProperty('format')
    expect(() => check({ lines: { fields: [{ name: 'item', type: 'text', section: 'Diğer' }] } })).toThrow()
  })
  it('bölümler: kaydın adı başta, seçilenler sırayla, notlar sonda', () => {
    const { fields } = check({}, [{ name: 'phone', type: 'text', section: 'İletişim' }, { name: 'memo', type: 'textarea', section: 'İletişim' }])
    expect(formSections(fields, 'Ziyaret').map(([title, own]) => [title, own.map((f) => f.name)])).toEqual([
      ['Ziyaret', ['code', 'name', 'startsOn', 'price', 'cost', 'reason']],
      ['İletişim', ['phone', 'memo']],
      ['Notlar', ['note']],
    ])
  })
  it('cümle içindeki kısaltma küçülmez', () => {
    expect(['Depo', 'İş emri', 'AQL tablosu', 'DÖF'].map(lowerFirst)).toEqual(['depo', 'iş emri', 'AQL tablosu', 'DÖF'])
  })
})
