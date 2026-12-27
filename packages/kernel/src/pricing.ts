import { __ } from './i18n.ts'
import { ValidationError } from './errors.ts'
import { Money, Quantity, divideRounded, ratio, type Ratio, type RoundingMode } from './money.ts'

/**
 * Belge satırı hesapları (Modül Kitapçığı 3: Tutar ve yuvarlama). Kural: satır tutarı =
 * miktar × birim fiyat × (1 − iskonto), kuruşa yarıma yuvarlanır (half-up); KDV satır bazında
 * hesaplanıp yuvarlanır; belge KDV'si satır KDV'lerinin toplamıdır (UBL-TR ile tutarlı).
 * Birim fiyat satır tutarından daha hassastır (ölçek 4). Saf TypeScript, I/O yok.
 */

export const UNIT_PRICE_SCALE = 4

/** Birim fiyat: ölçek 4 tam sayı (1,2345 TRY = 12345). */
export class UnitPrice {
  readonly value: number
  readonly currency: string

  private constructor(value: number, currency: string) {
    this.value = value
    this.currency = currency
    Object.freeze(this)
  }

  static of(value: number, currency: string): UnitPrice {
    if (!Number.isSafeInteger(value)) throw new ValidationError(__('Birim fiyat güvenli bir tam sayı olmalı: {value}', { value }))
    Money.zero(currency) // para birimi kodunu doğrular
    return new UnitPrice(value, currency)
  }

  static parse(text: string, currency: string, mode: RoundingMode = 'half-up'): UnitPrice {
    const q = Quantity.parse(text, 'price', UNIT_PRICE_SCALE, mode)
    return UnitPrice.of(q.value, currency)
  }

  toDecimalString(): string {
    return Quantity.of(this.value, 'price', UNIT_PRICE_SCALE).toDecimalString()
  }

  toJSON(): { value: number; currency: string } {
    return { value: this.value, currency: this.currency }
  }
}

export interface LineInput {
  readonly quantity: Quantity
  readonly unitPrice: UnitPrice
  /** Satır iskontosu oranı (ör. %10 = ratio(10, 100)). */
  readonly discount?: Ratio
  /** KDV oranı (ör. %20 = ratio(20, 100)). */
  readonly taxRate: Ratio
  /** KDV tevkifat oranı (ör. 7/10 = ratio(7, 10)). */
  readonly withholding?: Ratio
}

export interface LineAmounts {
  /** İskonto öncesi tutar. */
  readonly gross: Money
  readonly discount: Money
  /** Matrah (iskonto sonrası). */
  readonly net: Money
  readonly tax: Money
  /** KDV'nin tevkif edilen kısmı. */
  readonly withheld: Money
  /** Ödenecek: matrah + KDV − tevkifat. */
  readonly payable: Money
}

function assertUnitRatio(r: Ratio | undefined, what: string): void {
  if (r && (r.numerator < 0 || r.numerator > r.denominator)) throw new ValidationError(__('{what} 0 ile 1 arasında olmalı.', { what }))
}

export function computeLine(input: LineInput): LineAmounts {
  assertUnitRatio(input.discount, __('İskonto oranı'))
  assertUnitRatio(input.withholding, __('Tevkifat oranı'))
  if (input.taxRate.numerator < 0) throw new ValidationError(__('KDV oranı negatif olamaz.'))
  const currency = input.unitPrice.currency
  const exp = BigInt(Money.zero(currency).exponent)
  // miktar(ölçek q) × fiyat(ölçek 4) → küçük birim (ölçek exp): tek seferde yuvarla
  const raw = BigInt(input.quantity.value) * BigInt(input.unitPrice.value) * 10n ** exp
  const scale = 10n ** BigInt(input.quantity.scale + UNIT_PRICE_SCALE)
  const gross = Money.of(Number(divideRounded(raw, scale, 'half-up')), currency)
  const d = input.discount ?? ratio(0)
  // iskonto sonrası tutar ham değerden hesaplanır; iskonto = brüt − net (kuruş farkı oluşmaz)
  const netMinor = divideRounded(raw * BigInt(d.denominator - d.numerator), scale * BigInt(d.denominator), 'half-up')
  const net = Money.of(Number(netMinor), currency)
  const tax = net.multiply(input.taxRate, 'half-up')
  const withheld = tax.multiply(input.withholding ?? ratio(0), 'half-up')
  return {
    gross,
    discount: gross.subtract(net),
    net,
    tax,
    withheld,
    payable: net.add(tax).subtract(withheld),
  }
}

/** Belge toplamı: satır tutarlarının toplamı (yeniden yuvarlama yapılmaz). */
export function sumLines(lines: readonly LineAmounts[], currency: string): LineAmounts {
  const zero = Money.zero(currency)
  const total = { gross: zero, discount: zero, net: zero, tax: zero, withheld: zero, payable: zero }
  for (const l of lines) {
    for (const k of Object.keys(total) as Array<keyof LineAmounts>) total[k] = total[k].add(l[k])
  }
  return total
}

function gcd(a: number, b: number): number {
  return b === 0 ? Math.abs(a) || 1 : gcd(b, a % b)
}

/** Vergi oranına göre gruplanmış döküm (fatura altındaki "KDV %20 matrahı" satırları). */
export function taxBreakdown(lines: ReadonlyArray<{ readonly taxRate: Ratio; readonly amounts: LineAmounts }>, currency: string) {
  const groups = new Map<string, { rate: Ratio; base: Money; tax: Money; withheld: Money }>()
  for (const { taxRate, amounts } of lines) {
    const g0 = gcd(taxRate.numerator, taxRate.denominator)
    const key = `${taxRate.numerator / g0}/${taxRate.denominator / g0}`
    const g = groups.get(key) ?? { rate: taxRate, base: Money.zero(currency), tax: Money.zero(currency), withheld: Money.zero(currency) }
    groups.set(key, { rate: g.rate, base: g.base.add(amounts.net), tax: g.tax.add(amounts.tax), withheld: g.withheld.add(amounts.withheld) })
  }
  return [...groups.values()].sort((a, b) => a.rate.numerator / a.rate.denominator - b.rate.numerator / b.rate.denominator)
}

/**
 * Kur çevrimi: `rate` hedef para biriminin kaynak birim başına değeri, ondalık metin olarak
 * (ör. "38.123456"). Sonuç hedefin küçük birimine yarıma yuvarlanır.
 */
export function convertMoney(amount: Money, rate: string, to: string, mode: RoundingMode = 'half-up'): Money {
  const r = Quantity.parse(rate, 'rate', 6, mode)
  if (r.value <= 0) throw new ValidationError(__('Kur pozitif olmalı.'))
  const target = Money.zero(to)
  const num = BigInt(amount.amount) * BigInt(r.value) * 10n ** BigInt(target.exponent)
  const den = 10n ** BigInt(6 + amount.exponent)
  return Money.of(Number(divideRounded(num, den, mode)), to)
}

/**
 * Belge altı iskontoyu (veya masrafı) satırlara tutarlarıyla orantılı dağıtır; parçaların
 * toplamı tam olarak `total`'dır (en büyük kalan yöntemi).
 */
export function allocateProportional(total: Money, bases: readonly Money[]): Money[] {
  if (bases.length === 0) throw new ValidationError(__('En az bir satır gerekli.'))
  const sum = bases.reduce((a, b) => a + BigInt(b.amount), 0n)
  if (sum <= 0n) throw new ValidationError(__('Dağıtım tabanı pozitif olmalı.'))
  const amount = BigInt(total.amount)
  const sign = amount < 0n ? -1n : 1n
  const abs = amount * sign
  const parts = bases.map((b, i) => {
    const n = abs * BigInt(b.amount)
    return { i, q: n / sum, r: n % sum }
  })
  let rest = abs - parts.reduce((a, p) => a + p.q, 0n)
  for (const p of [...parts].sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i))) {
    if (rest === 0n) break
    p.q += 1n
    rest -= 1n
  }
  return parts.map((p) => Money.of(Number(p.q * sign), total.currency))
}
