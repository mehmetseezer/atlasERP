/** Module builder · alan ve düğme kuralları: salt okunur, sınır, koşullu görünürlük, bilgi isteyen düğme, menü grubu. */
import { describe, expect, it } from 'vitest'
import { checkDefinition, readDefinition, type EntityDefinition } from '../src/definition.ts'
import type { FieldInput } from '../src/fields.ts'

const KIND: FieldInput = { name: 'kind', type: 'select', required: true, options: [{ value: 'cash' }, { value: 'card' }] }
const definition = (fields: FieldInput[], over: Partial<EntityDefinition> = {}): EntityDefinition => ({
  version: 1,
  name: 'claim',
  fields: [{ name: 'name', type: 'text', required: true }, KIND, ...fields],
  ...over,
})
const check = (...args: Parameters<typeof definition>) => checkDefinition(readDefinition(JSON.stringify(definition(...args))))
const asking = (ask: object[]): Partial<EntityDefinition> => ({
  states: [{ id: 'draft' }, { id: 'rejected' }],
  transitions: [{ id: 'reject', from: ['draft'], to: 'rejected', ask: ask as never }],
})

describe('alan kuralları', () => {
  it('sınır sayı alanında verilir; varsayılan ve hazır değer sınıra uyar', () => {
    expect(check([{ name: 'rate', type: 'decimal', min: '0', max: '100', default: '20' }]).fields[2]).toMatchObject({ min: '0', max: '100' })
    expect(check([{ name: 'level', type: 'int', min: '-5', default: '-3' }]).fields[2]).toMatchObject({ min: '-5' })
    expect(() => check([{ name: 'rate', type: 'decimal', max: '100', default: '100.01' }])).toThrow(/En çok 100/)
    expect(() => check([{ name: 'rate', type: 'decimal', min: '9', max: '10.5' }])).not.toThrow()
    expect(() => check([{ name: 'rate', type: 'decimal', min: '10', max: '9' }])).toThrow(/büyük olamaz/)
    expect(() => check([{ name: 'note', type: 'text', max: '9' }])).toThrow(/yalnızca sayı/)
  })

  it('salt okunur alan zorunlu, kopyalanan ya da numara olamaz; satırda kullanılamaz', () => {
    expect(() => check([{ name: 'total', type: 'money', readOnly: true, required: true }])).toThrow(/zorunlu olamaz/)
    expect(() => check([{ name: 'on', type: 'date', readOnly: true, default: 'today' }])).toThrow(/sabit bir değer/)
    expect(() => check([], { lines: { fields: [{ name: 'note', type: 'text' }, { name: 'qty', type: 'int', readOnly: true }] } })).toThrow(/başlık alanlarında/)
  })

  it('koşul her zaman görünen bir seçim ya da evet/hayır alanına bakar', () => {
    const when = (field: string, values: string[], more: object = {}): FieldInput => ({ name: 'cardNo', type: 'text', showWhen: { field, values }, ...more })
    expect(() => check([when('kind', ['card'])])).not.toThrow()
    expect(() => check([when('name', ['x'])])).toThrow(/seçim listesi ya da evet\/hayır/)
    expect(() => check([when('kind', ['cheque'])])).toThrow(/"cheque" değeri yok/)
    expect(() => check([when('kind', [])])).toThrow(/en az bir değer/)
    expect(() => check([when('kind', ['card'], { required: true })])).toThrow(/göründüğünde zorunlu/)
    expect(() => check([{ name: 'vip', type: 'bool', showWhen: { field: 'kind', values: ['card'] } }, when('vip', ['true'])])).toThrow(/her zaman görünen/)
  })
})

describe('bilgi isteyen düğme', () => {
  const REASON: FieldInput = { name: 'reason', type: 'textarea', readOnly: true }
  it('kaydın alanını sorar', () => {
    expect(check([REASON], asking([{ field: 'reason', required: true }])).machine!.transitions[0]!.ask).toEqual([{ field: 'reason', required: true }])
  })
  it('sorulamayacak alanı nedeniyle reddeder', () => {
    expect(() => check([REASON], asking([{ field: 'yok' }]))).toThrow(/alan yok/)
    expect(() => check([REASON], asking([{ field: 'reason' }, { field: 'reason' }]))).toThrow(/iki kez/)
    expect(() => check([], asking([{ field: 'name' }]))).toThrow(/düğmede de zorunlu/)
    expect(() => check([{ name: 'no', type: 'number', pattern: 'T-{SEQ}' }], asking([{ field: 'no' }]))).toThrow(/değiştirilemez/)
    expect(() => check([], asking([{ field: 'name', zorunlu: true }]))).toThrow(/bilinmeyen anahtar/)
  })
})
