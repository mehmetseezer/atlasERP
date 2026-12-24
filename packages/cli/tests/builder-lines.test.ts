/** Module builder 4. dilim: satırlı belge tanımı, üretimi ve sonradan değişmesi. */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, describe, expect, it } from 'vitest'
import { makeEntityFrom, moduleNew, readDefinition, run, updateEntityFrom, type EntityDefinition } from '../src/index.ts'

const VAR = join(resolve(import.meta.dirname, '../../..'), 'var')
const dirs: string[] = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const HEADER: EntityDefinition = {
  version: 1,
  name: 'order',
  label: 'Sipariş',
  pluralLabel: 'Siparişler',
  fields: [{ name: 'customer', type: 'text', required: true, label: 'Müşteri' }],
  states: [{ id: 'draft' }, { id: 'posted' }],
  transitions: [{ id: 'post', from: ['draft'], to: 'posted' }],
}
const ORDER: EntityDefinition = {
  ...HEADER,
  transitions: [{ id: 'post', from: ['draft'], to: 'posted', requireLines: true }],
  lines: {
    fields: [
      { name: 'item', type: 'text', required: true, label: 'Ürün' },
      { name: 'qty', type: 'decimal', required: true, label: 'Miktar' },
      { name: 'price', type: 'money', required: true, label: 'Fiyat' },
    ],
    amount: { quantity: 'qty', price: 'price' },
    totals: [{ field: 'amount' }],
  },
}

function workspace(definition: EntityDefinition) {
  mkdirSync(VAR, { recursive: true })
  const root = mkdtempSync(join(VAR, 'cli-lines-'))
  dirs.push(root)
  moduleNew({ root, id: 'servis', name: 'Servis' }).apply()
  makeEntityFrom({ root, module: 'servis', definition }).apply()
  const at = (path: string) => join(root, 'addons/servis', path)
  const read = (path: string) => readFileSync(at(path), 'utf8')
  const saved = () => readDefinition(read('builder/order.json'))
  const update = (next: Partial<EntityDefinition>, backfill = {}) =>
    updateEntityFrom({ root, module: 'servis', definition: { ...saved(), ...next }, backfill })
  /** Migration'ları boş veritabanında sırayla çalıştırır; `between` ikinciden önce veri ekler. */
  const migrate = (between = '') => {
    const db = new DatabaseSync(':memory:')
    db.exec('PRAGMA foreign_keys = ON')
    readdirSync(at('infrastructure/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .forEach((f, i) => {
        if (i === 1) db.exec(between)
        db.exec(read(`infrastructure/migrations/${f}`))
      })
    return db
  }
  return { root, at, read, saved, update, migrate }
}

const filesOf = (w: ReturnType<typeof workspace>) =>
  readdirSync(w.at('.'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|edge|json)$/.test(f))
const sorted = (text: string) => text.split('\n').sort()

const OLD_ORDER = "INSERT INTO servis_orders (id, company_id, customer, created_at, updated_at) VALUES ('o1', 'c1', 'Eski', 'x', 'x');"

describe('satırlı belge', () => {
  it('komut satırı ile tanım dosyası aynı tanımı verir', () => {
    const w = workspace(ORDER)
    const out: string[] = []
    const io = { cwd: w.root, out: (l: string) => out.push(l), err: (l: string) => out.push(l) }
    const argv = [
      'make:entity', 'servis', 'invoice', '--label', 'Fatura', '--fields', 'customer:text!=Müşteri',
      '--states', 'draft,posted', '--transitions', 'post:draft>posted!',
      '--lines', 'item:text!=Ürün,qty:decimal!=Miktar,price:money!=Fiyat',
      '--line-amount', 'qty*price', '--line-totals', 'amount,qty=Adet toplamı',
    ]
    expect(run(argv, io), out.at(-1)).toBe(0)
    const made = readDefinition(w.read('builder/invoice.json'))
    expect(made.lines).toMatchObject({
      ...w.saved().lines,
      totals: [
        { field: 'amount', label: 'Genel toplam' },
        { field: 'qty', label: 'Adet toplamı' },
      ],
    })
    expect(made.transitions).toMatchObject([{ id: 'post', requireLines: true }])
  })

  it('satırsız kaydın çıktısında satır izi yoktur', () => {
    const w = workspace(HEADER)
    for (const f of filesOf(w)) expect(w.read(f), f).not.toMatch(/order-line|OrderLine|requireLines/)
  })

  it('hatalı satır tanımını reddeder', () => {
    const lines = ORDER.lines!
    const bad = (next: Partial<NonNullable<EntityDefinition['lines']>>, header: Partial<EntityDefinition> = {}) => () =>
      workspace({ ...ORDER, ...header, lines: { ...lines, ...next } })
    expect(bad({ fields: [] })).toThrow('en az bir alan')
    expect(bad({ fields: [...lines.fields, { name: 'code', type: 'code' }] })).toThrow('satırda kullanılamaz')
    expect(bad({ fields: [...lines.fields, { name: 'amount', type: 'money' }] })).toThrow('zaten var')
    expect(bad({ fields: [...lines.fields, { name: 'orderId', type: 'text' }] })).toThrow('zaten var')
    expect(bad({ amount: { quantity: 'item', price: 'price' } })).toThrow('sayı alanı olmalı')
    expect(bad({ amount: { quantity: 'qty', price: 'qty' } })).toThrow('farklı alanlar')
    expect(bad({ totals: [{ field: 'yok' }] })).toThrow('alanı yok')
    expect(bad({}, { fields: [...ORDER.fields, { name: 'amountTotal', type: 'money' }] })).toThrow('çakışıyor')
    expect(bad({}, { fields: [...ORDER.fields, { name: 'lines', type: 'text' }] })).toThrow('bu adı alamaz')
    expect(() => workspace({ ...HEADER, transitions: ORDER.transitions! })).toThrow('satırlı belgede')
    expect(() => readDefinition(JSON.stringify({ ...ORDER, lines: { ...lines, renk: 1 } }))).toThrow('bilinmeyen anahtar')
  })

  it('var olan kayda satır eklenir; sonuç sıfırdan üretilenle aynıdır', () => {
    const w = workspace(HEADER)
    w.update({ lines: ORDER.lines!, transitions: ORDER.transitions! }).apply()
    const fresh = workspace(ORDER)
    expect(filesOf(w).sort()).toEqual(filesOf(fresh).sort())
    for (const f of filesOf(w)) expect(sorted(w.read(f)), f).toEqual(sorted(fresh.read(f)))
    expect(w.update({}).preview()).toEqual([])
    const db = w.migrate(OLD_ORDER)
    expect(db.prepare('SELECT customer, amount_total FROM servis_orders').all()).toMatchObject([
      { customer: 'Eski', amount_total: null },
    ])
    expect(db.prepare('SELECT * FROM servis_order_lines').all()).toEqual([])
  })

  it('satır tablosuna sonradan alan, tutar ve toplam eklenir; kayıtlı satır kalır', () => {
    const { amount: _amount, totals: _totals, ...plain } = ORDER.lines!
    const w = workspace({ ...ORDER, lines: plain })
    const next = {
      ...ORDER.lines!,
      fields: [
        ...ORDER.lines!.fields,
        { name: 'unit', type: 'select', required: true, options: [{ value: 'ad' }, { value: 'kg' }] },
        { name: 'parentId', type: 'relation', target: 'order' },
      ],
      totals: [{ field: 'amount' }, { field: 'qty' }],
    }
    expect(() => w.update({ lines: next }).preview()).toThrow('mevcut kayıtlara yazılacak değeri verin')
    expect(() => w.update({ lines: next }, { 'unit': 'ad', 'lines.unit': 'ad' }).preview()).toThrow('yalnızca yeni alanda')
    w.update({ lines: next }, { 'lines.unit': 'ad' }).apply()
    const fresh = workspace({ ...ORDER, lines: next })
    for (const f of filesOf(w)) expect(sorted(w.read(f)), f).toEqual(sorted(fresh.read(f)))
    const db = w.migrate(
      `${OLD_ORDER} INSERT INTO servis_order_lines (id, company_id, order_id, sequence, item, qty, price) VALUES ('l1', 'c1', 'o1', 1, 'Vida', '2', '3');`
    )
    expect(db.prepare('SELECT item, unit, amount FROM servis_order_lines').all()).toMatchObject([
      { item: 'Vida', unit: 'ad', amount: null },
    ])
    expect(db.prepare('SELECT amount_total, qty_total FROM servis_orders').all()).toMatchObject([
      { amount_total: null, qty_total: null },
    ])
  })

  it('kayıtlı belgeleri bozacak satır değişikliğini reddeder', () => {
    const w = workspace(ORDER)
    const lines = w.saved().lines!
    const { lines: _lines, ...without } = w.saved()
    expect(() => updateEntityFrom({ root: w.root, module: 'servis', definition: without }).preview()).toThrow(
      /satır isteyen düğme|satırlar sonradan/
    )
    const change = (next: Partial<typeof lines>) => () => w.update({ lines: { ...lines, ...next } }).preview()
    expect(change({ fields: lines.fields.slice(1) })).toThrow('kaldırılamaz')
    expect(change({ amount: { quantity: 'price', price: 'qty' } })).toThrow('sonradan değiştirilemez')
    expect(change({ totals: [] })).toThrow('toplam sonradan kaldırılamaz')
  })
})
