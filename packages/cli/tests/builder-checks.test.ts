/** Modül oluşturucu · alanlar arası kontroller, düğmenin koşulları ve doldurduğu alanlar (ADR-0058). */
import { describe, expect, it } from 'vitest'
import { brokenRules, type RecordRule } from '@atlas/sdk'
import { checkDefinition, readDefinition, type EntityDefinition } from '../src/definition.ts'
import { resolveRules } from '../src/rules.ts'

const definition = (over: object = {}): EntityDefinition =>
  readDefinition(
    JSON.stringify({
      version: 1,
      name: 'job',
      fields: [
        { name: 'name', type: 'text', required: true, label: 'Ad' },
        { name: 'startsOn', type: 'date', label: 'Başlangıç tarihi' },
        { name: 'endsOn', type: 'date', label: 'Bitiş' },
        { name: 'price', type: 'money', label: 'Ücret' },
        { name: 'cost', type: 'money', label: 'Maliyet', permission: 'cost' },
        { name: 'paid', type: 'bool', label: 'Ödendi' },
        { name: 'ownerId', type: 'relation', target: 'base.user', label: 'Sorumlu' },
        { name: 'closedOn', type: 'date', label: 'Kapanış', readOnly: true },
      ],
      ...over,
    })
  )
const step = (more: object, to = 'done') => ({ states: [{ id: 'open' }, { id: 'done' }], transitions: [{ id: 'finish', from: ['open'], to: 'done' }, { id: 'extra', from: ['open'], to, ...more }] })
const messages = (checks: object[]) => {
  const d = definition({ checks })
  return resolveRules(d, checkDefinition(d)).checks.map((c) => c.message)
}

describe('kontroller', () => {
  it('açıklama alan adlarından kurulur, verilen açıklama kullanılır', () => {
    expect(
      messages([
        { field: 'endsOn', op: 'gte', other: 'startsOn' },
        { field: 'startsOn', op: 'lte', value: 'today' },
        { field: 'price', op: 'gt', value: '0', message: 'Ücret girin.' },
        { field: 'paid', op: 'eq', value: 'true' },
      ])
    ).toEqual(['Bitiş Başlangıç tarihinden önce olamaz.', 'Başlangıç tarihi bugünün tarihinden sonra olamaz.', 'Ücret girin.', 'Ödendi "Evet" olmalı.'])
  })

  it.each([
    [{ field: 'yok', op: 'filled' }, /alanı yok/],
    [{ field: 'cost', op: 'gt', value: '0' }, /izne bağlı/],
    [{ field: 'name', op: 'gt', value: 'a' }, /sayı ve tarih/],
    [{ field: 'price', op: 'gt', other: 'startsOn' }, /türleri farklı/],
    [{ field: 'price', op: 'gt' }, /alan ya da değerden biri/],
    [{ field: 'price', op: 'gt', value: 'çok' }, /uygun değil/],
    [{ field: 'price', op: 'büyük', value: '1' }, /karşılaştırma/],
    [{ field: 'closedOn', op: 'filled' }, /düzeltebileceği/],
    [{ field: 'price', op: 'filled', when: { field: 'name', values: ['x'] } }, /seçim listesi ya da evet/],
  ])('uygun olmayan kontrol reddedilir: %j', (check, message) => {
    expect(() => messages([check])).toThrow(message)
  })
})

describe('düğmenin koşulu ve doldurduğu alanlar', () => {
  const check = (more: object, to?: string) => checkDefinition(definition(step(more, to)))
  it('alan dolduran düğme aynı durumda kalabilir; doldurmayan kalamaz', () => {
    expect(() => check({ set: { ownerId: '$me' } }, 'open')).not.toThrow()
    expect(() => check({ when: [{ field: 'price', op: 'gt', value: '0' }] }, 'open')).toThrow(/aynı duruma/)
  })
  it.each([
    [{ set: { closedOn: '$me' } }, /kullanıcı bağlantısına/],
    [{ set: { price: '$today' } }, /tarih alanına/],
    [{ set: { name: '' } }, /boşaltılamaz/],
    [{ set: { name: '$startsOn' } }, /türleri farklı/],
    [{ set: { closedOn: '$today' }, ask: [{ field: 'closedOn' }] }, /zaten soruyor/],
    [{ when: [{ field: 'cost', op: 'filled' }] }, /izne bağlı/],
  ])('uygun olmayan düğme reddedilir: %j', (more, message) => {
    expect(() => check(more)).toThrow(message)
  })
})

describe('brokenRules', () => {
  const rule = (over: Partial<RecordRule>): RecordRule => ({ column: 'a', path: 'a', op: 'gte', message: 'olmaz', ...over })
  const broken = (r: RecordRule, row: Record<string, unknown>, skipBlank = true) => brokenRules([r], row, { today: '2026-12-26', skipBlank }).length
  it('sayıyı değer olarak, tarihi gün olarak karşılaştırır', () => {
    expect(broken(rule({ numeric: true, value: '9' }), { a: '10' })).toBe(0)
    expect(broken(rule({ numeric: true, other: 'b' }), { a: '1.0', b: '1' })).toBe(0)
    expect(broken(rule({ op: 'lte', value: 'today' }), { a: '2026-12-27' })).toBe(1)
  })
  it('boş değer kaydederken atlanır, düğme koşulunu sağlamaz', () => {
    expect(broken(rule({ value: '1', numeric: true }), { a: null })).toBe(0)
    expect(broken(rule({ value: '1', numeric: true }), { a: null }, false)).toBe(1)
    expect(broken(rule({ op: 'filled' }), { a: '' })).toBe(1)
  })
  it('koşullu kural yalnızca koşulu sağlanınca denetlenir', () => {
    const r = rule({ op: 'filled', when: { column: 'k', values: ['1'] } })
    expect(broken(r, { a: '', k: 0 })).toBe(0)
    expect(broken(r, { a: '', k: 1 })).toBe(1)
  })
})
