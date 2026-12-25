/**
 * Satırlı belge tanımı: başlık kaydının altındaki satır tablosu, satır tutarı ve belge toplamları.
 *
 *   --lines        "itemId:relation(item)!=Ürün,qty:decimal!=Miktar,unitPrice:money!=Birim fiyat"
 *   --line-amount  "qty*unitPrice=Tutar"            satır tutarı: miktar × birim fiyat, kuruşa yuvarlanır
 *   --line-totals  "amount=Genel toplam,qty=Toplam miktar"   belgede saklanan toplamlar
 *
 * Vergi, iskonto, maliyet ve denge kuralı üretilmez; yeri modülün domain/<kayıt>.ts dosyasıdır.
 */
import {
  buildFields,
  checkLabel,
  FieldSpecError,
  isNumeric,
  rejectRecordOnly,
  parseFields,
  type Field,
  type FieldInput,
  type FieldType,
} from './fields.ts'
import { column } from './naming.ts'

/** Tanım dosyasındaki biçim */
export interface LinesInput {
  readonly label?: string
  readonly fields: readonly FieldInput[]
  readonly amount?: { readonly label?: string; readonly quantity: string; readonly price: string }
  readonly totals?: ReadonlyArray<{ readonly field: string; readonly label?: string }>
}

export interface LineTotal {
  /** Toplanan satır alanı; satır tutarı için AMOUNT */
  readonly field: string
  /** Başlıktaki ad ve kolon: amountTotal, amount_total */
  readonly name: string
  readonly column: string
  readonly label: string
  readonly type: FieldType
}

export interface Lines {
  readonly label: string
  readonly fields: readonly Field[]
  readonly amount?: { readonly label: string; readonly quantity: string; readonly price: string }
  readonly totals: readonly LineTotal[]
}

export const AMOUNT = 'amount'
/** Kod ve belge numarası şirket içinde benzersizdir, satırda anlamı yoktur; gizli alan kaydın başlığındadır. */
export const NOT_IN_LINES: readonly string[] = ['code', 'number', 'secret']

/** `parent`: satırın bağlı olduğu kaydın camelCase adı; `header`: başlık alanları. */
export function buildLines(input: LinesInput, parent: string, header: readonly Field[]): Lines {
  checkLabel('satır bölümü', input.label)
  const fields = buildFields(input.fields, { record: true })
  rejectRecordOnly(fields)
  const reserved = ['sequence', `${parent}Id`, ...(input.amount ? [AMOUNT] : [])]
  for (const f of fields) {
    if (f.help || f.section) throw new FieldSpecError(`satır alanı "${f.name}": açıklama ve form bölümü yalnızca başlık alanlarında verilir`)
    if (NOT_IN_LINES.includes(f.type))
      throw new FieldSpecError(`satır alanı "${f.name}": ${f.type} türü satırda kullanılamaz`)
    if (reserved.some((name) => name === f.name || column(name) === f.column))
      throw new FieldSpecError(`satır alanı "${f.name}": bu ad her satırda zaten var`)
    // Seçim listesi türleri <Kayıt>Line<Alan> adını alır; başlıktaki lineKind ile satırdaki kind çakışır.
    if (f.type === 'select' && header.some((h) => h.type === 'select' && h.name === `line${f.name[0]!.toUpperCase()}${f.name.slice(1)}`))
      throw new FieldSpecError(`satır alanı "${f.name}": başlıktaki seçim listesiyle adı çakışıyor`)
  }
  if (header.some((f) => f.name === 'lines')) throw new FieldSpecError('"lines": satırlı belgede başlık alanı bu adı alamaz')

  const numeric = (name: string, at: string) => {
    const f = fields.find((x) => x.name === name)
    if (!f) throw new FieldSpecError(`${at}: satırda "${name}" alanı yok`)
    if (!isNumeric(f)) throw new FieldSpecError(`${at}: "${name}" sayı alanı olmalı (int, decimal, money)`)
    return f
  }
  if (input.amount) {
    checkLabel('satır tutarı', input.amount.label)
    numeric(input.amount.quantity, 'satır tutarı')
    numeric(input.amount.price, 'satır tutarı')
    if (input.amount.quantity === input.amount.price)
      throw new FieldSpecError('satır tutarı: miktar ve fiyat farklı alanlar olmalı')
  }
  const amount = input.amount ? { ...input.amount, label: input.amount.label?.trim() || 'Tutar' } : undefined

  const totals: LineTotal[] = []
  for (const { field, label } of input.totals ?? []) {
    checkLabel(`"${field}" toplamı`, label)
    if (field === AMOUNT && !amount && !fields.some((f) => f.name === AMOUNT))
      throw new FieldSpecError('toplam: satır tutarı tanımlı değil (--line-amount "qty*unitPrice")')
    const source = field === AMOUNT && amount ? undefined : numeric(field, 'toplam')
    const name = `${field}Total`
    if (totals.some((t) => t.field === field)) throw new FieldSpecError(`"${field}": toplam iki kez tanımlanmış`)
    if (header.some((f) => f.name === name || f.column === column(name)))
      throw new FieldSpecError(`"${name}": toplam adı başlıktaki bir alanla çakışıyor`)
    totals.push({
      field,
      name,
      column: column(name),
      label: label?.trim() || (source ? `Toplam ${source.label.toLocaleLowerCase('tr-TR')}` : 'Genel toplam'),
      type: source?.type ?? 'money',
    })
  }
  return { label: input.label?.trim() || 'Satırlar', fields, ...(amount ? { amount } : {}), totals }
}

/** Komut satırı bayraklarını tanım biçimine çevirir. */
export function parseLines(
  o: { readonly fields: string; readonly label?: string; readonly amount?: string; readonly totals?: string },
  fieldInput: (f: Field) => FieldInput
): LinesInput {
  const labelled = (raw: string) => {
    const [id = '', label] = raw.split(/=(.*)/s, 2).map((part) => part.trim())
    return { id, ...(label ? { label } : {}) }
  }
  let amount: LinesInput['amount']
  if (o.amount) {
    const { id, ...label } = labelled(o.amount)
    const [quantity, price, ...rest] = id.split('*').map((part) => part.trim())
    if (!quantity || !price || rest.length)
      throw new FieldSpecError(`--line-amount "${o.amount}": miktar*fiyat[=Etiket] biçiminde olmalı (örnek: qty*unitPrice=Tutar)`)
    amount = { ...label, quantity, price }
  }
  const totals = (o.totals ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(labelled)
    .map(({ id, ...label }) => ({ field: id, ...label }))
  return {
    ...(o.label ? { label: o.label } : {}),
    fields: parseFields(o.fields, { record: true }).map(fieldInput),
    ...(amount ? { amount } : {}),
    ...(totals.length ? { totals } : {}),
  }
}

/** Satır yapısı kayıtlı belgeleri bozmadan yalnızca büyür. */
export function checkLinesChange(before: Lines | undefined, after: Lines | undefined): void {
  if (!before) return
  if (!after) throw new FieldSpecError('satırlar sonradan kaldırılamaz (kayıtlı belgelerin satırları var)')
  const [a, b] = [before.amount, after.amount]
  if (a && (a.quantity !== b?.quantity || a.price !== b.price))
    throw new FieldSpecError(
      'satır tutarının alanları sonradan değiştirilemez; kayıtlı tutarlar eski hesapla kalır. Kuralı domain dosyasında değiştirin'
    )
  const gone = before.totals.find((t) => !after.totals.some((x) => x.field === t.field))
  if (gone) throw new FieldSpecError(`"${gone.field}": toplam sonradan kaldırılamaz`)
}
