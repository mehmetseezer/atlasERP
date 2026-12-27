import { __ } from './i18n.ts'
import { ValidationError } from './errors.ts'

/**
 * Para ve miktar (PDF 2.3, 7.3, 10.4): float YASAK. Para küçük birim
 * (minor unit) cinsinden tam sayı + para birimi; miktar ölçekli tam sayı +
 * birim olarak tutulur. Ara hesaplar bigint ile yapılır; sonuç güvenli tam
 * sayı aralığının (±2^53) dışına çıkarsa hata verilir. Saf TypeScript, I/O yok.
 */

export type RoundingMode = 'half-up' | 'half-even' | 'down' | 'up'

/** ISO 4217 küçük birim basamakları; listede olmayanlar 2 kabul edilir. */
const CURRENCY_EXPONENTS: Readonly<Record<string, number>> = {
  BHD: 3,
  CLP: 0,
  IQD: 3,
  ISK: 0,
  JOD: 3,
  JPY: 0,
  KRW: 0,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
  UGX: 0,
  VND: 0,
  XAF: 0,
  XOF: 0,
}

const CURRENCY_CODE = /^[A-Z]{3}$/
const DECIMAL = /^([+-])?(\d+)(?:\.(\d+))?$/

export function currencyExponent(currency: string): number {
  return CURRENCY_EXPONENTS[currency] ?? 2
}

function assertSafe(value: bigint, what: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new ValidationError(__('{what} güvenli tam sayı aralığını aşıyor.', { what }))
  }
  return Number(value)
}

function assertInteger(value: number, what: string): void {
  if (!Number.isSafeInteger(value)) throw new ValidationError(__('{what} güvenli bir tam sayı olmalı (float yasak): {value}', { what, value }))
}

/** numerator / denominator bölümünü verilen kipe göre yuvarlar (denominator > 0). */
export function divideRounded(numerator: bigint, denominator: bigint, mode: RoundingMode): bigint {
  if (denominator <= 0n) throw new ValidationError(__('Bölen pozitif olmalı.'))
  const negative = numerator < 0n
  const abs = negative ? -numerator : numerator
  let quotient = abs / denominator
  const remainder = abs % denominator
  if (remainder !== 0n) {
    const twice = remainder * 2n
    const roundAway =
      mode === 'up' ||
      (mode === 'half-up' && twice >= denominator) ||
      (mode === 'half-even' && (twice > denominator || (twice === denominator && quotient % 2n === 1n)))
    if (roundAway) quotient += 1n
  }
  return negative ? -quotient : quotient
}

/** Ondalık metni ("12.345") verilen ölçekte tam sayıya çevirir; fazla basamak yuvarlanır. */
function parseScaled(text: string, scale: number, mode: RoundingMode, what: string): bigint {
  const match = DECIMAL.exec(text.trim())
  if (!match) throw new ValidationError(__('{what} geçerli bir ondalık sayı değil: "{text}"', { what, text }))
  const [, sign, whole, fraction = ''] = match
  const digits = BigInt(whole! + fraction)
  const raw = sign === '-' ? -digits : digits
  const diff = scale - fraction.length
  return diff >= 0 ? raw * 10n ** BigInt(diff) : divideRounded(raw, 10n ** BigInt(-diff), mode)
}

function formatScaled(value: number, scale: number): string {
  const negative = value < 0
  const digits = String(Math.abs(value)).padStart(scale + 1, '0')
  const body = scale === 0 ? digits : `${digits.slice(0, -scale)}.${digits.slice(-scale)}`
  return negative ? `-${body}` : body
}

/** Oran: tam sayı pay/payda (örn. %18 KDV = 18/100). Float kullanılmaz. */
export interface Ratio {
  readonly numerator: number
  readonly denominator: number
}

export function ratio(numerator: number, denominator = 1): Ratio {
  assertInteger(numerator, __('Oran payı'))
  assertInteger(denominator, __('Oran paydası'))
  if (denominator <= 0) throw new ValidationError(__('Oran paydası pozitif olmalı.'))
  return Object.freeze({ numerator, denominator })
}

export class Money {
  /** Küçük birim cinsinden tutar (TRY için kuruş). */
  readonly amount: number
  readonly currency: string

  private constructor(amount: number, currency: string) {
    this.amount = amount
    this.currency = currency
    Object.freeze(this)
  }

  /** Küçük birim cinsinden tam sayıyla oluşturur: Money.of(1250, 'TRY') = 12,50 TL. */
  static of(amountMinor: number, currency: string): Money {
    assertInteger(amountMinor, __('Para tutarı'))
    if (!CURRENCY_CODE.test(currency)) throw new ValidationError(__('Geçersiz para birimi kodu: "{currency}"', { currency }))
    return new Money(amountMinor === 0 ? 0 : amountMinor, currency)
  }

  static zero(currency: string): Money {
    return Money.of(0, currency)
  }

  /** "12.50" gibi ondalık metinden; fazla basamak verilen kipe göre yuvarlanır. */
  static parse(text: string, currency: string, mode: RoundingMode = 'half-up'): Money {
    const scale = currencyExponent(currency)
    return Money.of(assertSafe(parseScaled(text, scale, mode, __('Para tutarı')), __('Para tutarı')), currency)
  }

  get exponent(): number {
    return currencyExponent(this.currency)
  }

  add(other: Money): Money {
    this.#assertSameCurrency(other)
    return Money.of(assertSafe(BigInt(this.amount) + BigInt(other.amount), __('Toplam')), this.currency)
  }

  subtract(other: Money): Money {
    this.#assertSameCurrency(other)
    return Money.of(assertSafe(BigInt(this.amount) - BigInt(other.amount), __('Fark')), this.currency)
  }

  negate(): Money {
    return Money.of(-this.amount, this.currency)
  }

  /** Tam sayı ya da oranla çarpar (örn. KDV: ratio(18, 100)); sonuç yuvarlanır. */
  multiply(factor: number | Ratio, mode: RoundingMode = 'half-up'): Money {
    const r = typeof factor === 'number' ? ratio(factor) : factor
    const value = divideRounded(BigInt(this.amount) * BigInt(r.numerator), BigInt(r.denominator), mode)
    return Money.of(assertSafe(value, __('Çarpım')), this.currency)
  }

  /** Birim fiyat × miktar: miktarın ölçeği hesaba katılır. */
  times(quantity: Quantity, mode: RoundingMode = 'half-up'): Money {
    const value = divideRounded(BigInt(this.amount) * BigInt(quantity.value), 10n ** BigInt(quantity.scale), mode)
    return Money.of(assertSafe(value, __('Tutar')), this.currency)
  }

  /**
   * Tutarı oranlara göre kuruş kaybetmeden böler (örn. taksit). Artan küçük
   * birimler baştaki paylara birer birer dağıtılır; parçaların toplamı her
   * zaman tutara eşittir.
   */
  allocate(weights: readonly number[]): Money[] {
    if (weights.length === 0) throw new ValidationError(__('En az bir pay gerekli.'))
    for (const w of weights) {
      assertInteger(w, __('Pay'))
      if (w < 0) throw new ValidationError(__('Pay negatif olamaz.'))
    }
    const total = weights.reduce((a, b) => a + BigInt(b), 0n)
    if (total === 0n) throw new ValidationError(__('Payların toplamı sıfır olamaz.'))
    const amount = BigInt(this.amount)
    const parts = weights.map((w) => (amount * BigInt(w)) / total)
    let remainder = amount - parts.reduce((a, b) => a + b, 0n)
    const step = remainder < 0n ? -1n : 1n
    for (let i = 0; remainder !== 0n; i = (i + 1) % parts.length) {
      if (weights[i] === 0) continue
      parts[i] = parts[i]! + step
      remainder -= step
    }
    return parts.map((p) => Money.of(Number(p), this.currency))
  }

  compare(other: Money): -1 | 0 | 1 {
    this.#assertSameCurrency(other)
    return this.amount === other.amount ? 0 : this.amount < other.amount ? -1 : 1
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.amount === other.amount
  }

  isZero(): boolean {
    return this.amount === 0
  }

  isNegative(): boolean {
    return this.amount < 0
  }

  /** Makine okunur ondalık metin ("12.50"); gösterim biçimlendirmesi arayüz katmanındadır. */
  toDecimalString(): string {
    return formatScaled(this.amount, this.exponent)
  }

  toJSON(): { amount: number; currency: string } {
    return { amount: this.amount, currency: this.currency }
  }

  toString(): string {
    return `${this.toDecimalString()} ${this.currency}`
  }

  #assertSameCurrency(other: Money): void {
    if (other.currency !== this.currency) {
      throw new ValidationError(__('Farklı para birimleri birlikte kullanılamaz: {currency} / {currency2}', { currency: this.currency, currency2: other.currency }))
    }
  }
}

const UNIT_CODE = /^[A-Za-z0-9_.-]{1,16}$/

export class Quantity {
  /** Ölçekli tam sayı: value / 10^scale. */
  readonly value: number
  readonly scale: number
  /** Ölçü birimi kodu (örn. "adet", "kg"); birim dönüşümü bu sınıfın işi değildir. */
  readonly unit: string

  private constructor(value: number, scale: number, unit: string) {
    this.value = value
    this.scale = scale
    this.unit = unit
    Object.freeze(this)
  }

  static of(value: number, unit: string, scale = 0): Quantity {
    assertInteger(value, __('Miktar'))
    if (!Number.isInteger(scale) || scale < 0 || scale > 9) throw new ValidationError(__('Miktar ölçeği 0–9 arasında olmalı.'))
    if (!UNIT_CODE.test(unit)) throw new ValidationError(__('Geçersiz birim kodu: "{unit}"', { unit }))
    return new Quantity(value === 0 ? 0 : value, scale, unit)
  }

  static parse(text: string, unit: string, scale: number, mode: RoundingMode = 'half-up'): Quantity {
    return Quantity.of(assertSafe(parseScaled(text, scale, mode, __('Miktar')), __('Miktar')), unit, scale)
  }

  /** Ölçeği değiştirir; küçültmede yuvarlanır. */
  rescale(scale: number, mode: RoundingMode = 'half-up'): Quantity {
    if (scale === this.scale) return this
    const diff = scale - this.scale
    const value =
      diff > 0 ? BigInt(this.value) * 10n ** BigInt(diff) : divideRounded(BigInt(this.value), 10n ** BigInt(-diff), mode)
    return Quantity.of(assertSafe(value, __('Miktar')), this.unit, scale)
  }

  add(other: Quantity): Quantity {
    const [a, b] = this.#aligned(other)
    return Quantity.of(assertSafe(BigInt(a.value) + BigInt(b.value), __('Toplam')), this.unit, a.scale)
  }

  subtract(other: Quantity): Quantity {
    const [a, b] = this.#aligned(other)
    return Quantity.of(assertSafe(BigInt(a.value) - BigInt(b.value), __('Fark')), this.unit, a.scale)
  }

  multiply(factor: number | Ratio, mode: RoundingMode = 'half-up'): Quantity {
    const r = typeof factor === 'number' ? ratio(factor) : factor
    const value = divideRounded(BigInt(this.value) * BigInt(r.numerator), BigInt(r.denominator), mode)
    return Quantity.of(assertSafe(value, __('Çarpım')), this.unit, this.scale)
  }

  compare(other: Quantity): -1 | 0 | 1 {
    const [a, b] = this.#aligned(other)
    return a.value === b.value ? 0 : a.value < b.value ? -1 : 1
  }

  equals(other: Quantity): boolean {
    return other.unit === this.unit && this.compare(other) === 0
  }

  isZero(): boolean {
    return this.value === 0
  }

  isNegative(): boolean {
    return this.value < 0
  }

  toDecimalString(): string {
    return formatScaled(this.value, this.scale)
  }

  toJSON(): { value: number; scale: number; unit: string } {
    return { value: this.value, scale: this.scale, unit: this.unit }
  }

  toString(): string {
    return `${this.toDecimalString()} ${this.unit}`
  }

  #aligned(other: Quantity): [Quantity, Quantity] {
    if (other.unit !== this.unit) {
      throw new ValidationError(__('Farklı birimler birlikte kullanılamaz: {unit} / {unit2}', { unit: this.unit, unit2: other.unit }))
    }
    const scale = Math.max(this.scale, other.scale)
    return [this.rescale(scale), other.rescale(scale)]
  }
}
