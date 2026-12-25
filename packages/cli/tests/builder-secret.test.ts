/** Module builder · gizli alan: nerede kullanılabilir, sonradan nasıl değişir. */
import { describe, expect, it } from 'vitest'
import { checkDefinition, fieldInput, readDefinition, type EntityDefinition } from '../src/definition.ts'
import { addedFields, sealedLater } from '../src/evolve.ts'
import { buildFields, parseFields, type FieldInput } from '../src/fields.ts'

const NAME: FieldInput = { name: 'name', type: 'text', required: true }
const ID: FieldInput = { name: 'nationalId', type: 'secret', format: 'tckn' }
const check = (over: Partial<EntityDefinition>) =>
  checkDefinition(readDefinition(JSON.stringify({ version: 1, name: 'guest', fields: [NAME, ID], ...over })))
const fields = (...list: FieldInput[]) => buildFields([NAME, ...list], { record: true })

describe('gizli alan', () => {
  it('komut satırı ve tanım dosyası aynı alanı verir', () => {
    const [, parsed] = parseFields('name:text!=Ad,nationalId:secret(tckn)!=TCKN', { record: true })
    expect(parsed).toMatchObject({ type: 'secret', format: 'tckn', required: true, label: 'TCKN' })
    expect(fieldInput(parsed!)).toEqual({ name: 'nationalId', type: 'secret', format: 'tckn', required: true, label: 'TCKN' })
    expect(() => parseFields('nationalId:secret=TCKN', { record: true })).toThrow(/biçim tckn, iban, text/)
  })

  it('değerin açığa çıkacağı yerde kullanılamaz', () => {
    expect(() => fields({ ...ID, default: '1' })).toThrow(/varsayılan değer almaz/)
    expect(() => fields({ ...ID, readOnly: true })).toThrow(/salt okunur işaretlenmez/)
    expect(() => buildFields([ID])).toThrow(/yalnızca kayıt türü/)
    expect(() => check({ lines: { fields: [ID] } })).toThrow(/satırda kullanılamaz/)
    const step = { id: 'check', from: ['draft'], to: 'done' }
    const states = [{ id: 'draft' }, { id: 'done' }]
    expect(() => check({ states, transitions: [{ ...step, ask: [{ field: 'nationalId' }] }] })).toThrow(/gizli "nationalId"/)
    expect(() => check({ states, transitions: [{ ...step, id: 'reveal' }] })).toThrow(/düğmenin kodunu değiştirin/)
    expect(() => check({ fields: [{ name: 'code', type: 'code', required: true }, ID], seeds: [{ code: 'A', nationalId: '10000000146' }] })).toThrow(/gizli "nationalId"/)
  })

  it('indeks kolonunun adı başka alanla çakışamaz', () => {
    expect(() => fields(ID, { name: 'nationalIdIndex', type: 'text' })).toThrow(/çakışıyor/)
  })

  it('metin gizliye çevrilir; gizli metne ya da başka biçime çevrilmez', () => {
    const [text, secret] = [fields({ name: 'nationalId', type: 'text' }), fields(ID)]
    expect(addedFields(text, secret)).toEqual([])
    expect(sealedLater(text, secret).map((f) => f.name)).toEqual(['nationalId'])
    expect(() => addedFields(secret, text)).toThrow(/türü sonradan değiştirilemez/)
    expect(() => addedFields(secret, fields({ ...ID, format: 'text' }))).toThrow(/biçimi sonradan/)
  })
})
