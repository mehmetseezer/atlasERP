import { divideRounded, ValidationError, __ } from '@atlas/kernel'

/** Kurların ölçeği: 1 birim yabancı paranın TL karşılığı 10^6 ile çarpılmış tam sayıdır. */
export const RATE_SCALE = 6
const RATE_FACTOR = 10n ** BigInt(RATE_SCALE)
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)

export const RATE_TYPES = ['buying', 'selling', 'effective_buying', 'effective_selling'] as const
export type RateType = (typeof RATE_TYPES)[number]

export const TAX_TYPES = [
  'vat',
  'withholding_vat',
  'special_consumption',
  'stamp',
  'income_withholding',
  'communication',
  'accommodation',
] as const
export type TaxType = (typeof TAX_TYPES)[number]

export const TAX_SCOPES = ['sale', 'purchase', 'both'] as const
export type TaxScope = (typeof TAX_SCOPES)[number]

function safe(value: bigint, what: string): number {
  if (value > MAX_SAFE || value < -MAX_SAFE) throw new ValidationError(__('{what} güvenli tam sayı aralığını aşıyor.', { what }))
  return Number(value)
}

/** "51.2131" gibi ondalık metni 10^6 ölçekli kura çevirir; fazla basamak kabul edilmez. */
export function parseRate(text: string): number {
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(text.trim())
  if (!m) throw new ValidationError(__('Geçersiz kur: "{text}" (en çok 6 ondalık basamak)', { text }))
  const value = BigInt(m[1]!) * RATE_FACTOR + BigInt((m[2] ?? '').padEnd(RATE_SCALE, '0'))
  if (value <= 0n) throw new ValidationError(__('Kur sıfırdan büyük olmalı.'))
  return safe(value, __('Kur'))
}

/** TCMB'nin `unit` birim için verdiği kuru 1 birime indirger (JPY: 100 birim). */
export function perUnitRate(text: string, unit: number): number {
  if (!Number.isSafeInteger(unit) || unit < 1) throw new ValidationError(__('Geçersiz kur birimi: {unit}', { unit }))
  return Number(divideRounded(BigInt(parseRate(text)), BigInt(unit), 'half-up'))
}

export function formatRate(rate: number): string {
  const v = BigInt(rate)
  const frac = (v % RATE_FACTOR).toString().padStart(RATE_SCALE, '0')
  return `${v / RATE_FACTOR}.${frac}`
}

/** "1234.5" → küçük birim (exponent basamak); fazla basamak yarım-yukarı yuvarlanır. */
export function parseAmount(text: string, exponent: number): number {
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text.trim())
  if (!m) throw new ValidationError(__('Geçersiz tutar: "{text}"', { text }))
  const digits = m[3] ?? ''
  const scaled = BigInt(m[2]! + digits)
  const value = divideRounded(scaled * 10n ** BigInt(exponent), 10n ** BigInt(digits.length), 'half-up')
  return safe(m[1] ? -value : value, __('Tutar'))
}

export function formatAmount(minor: number, exponent: number): string {
  const negative = minor < 0
  const abs = BigInt(Math.abs(minor))
  if (exponent === 0) return `${negative ? '-' : ''}${abs}`
  const factor = 10n ** BigInt(exponent)
  return `${negative ? '-' : ''}${abs / factor}.${(abs % factor).toString().padStart(exponent, '0')}`
}

/**
 * Tutarı bir para biriminden diğerine çevirir. Kurlar TL karşılığıdır (TRY için 10^6); çapraz
 * çevrim TL üzerinden yapılır: tutar × kaynak kuru ÷ hedef kuru. Hesap bigint ile kesin yapılır
 * ve hedefin küçük birimine tek seferde yarım-yukarı yuvarlanır.
 */
export function convertAmount(
  amountMinor: number,
  from: { exponent: number; rate: number },
  to: { exponent: number; rate: number }
): number {
  const numerator = BigInt(amountMinor) * BigInt(from.rate) * 10n ** BigInt(to.exponent)
  const denominator = BigInt(to.rate) * 10n ** BigInt(from.exponent)
  const negative = numerator < 0n
  const value = divideRounded(negative ? -numerator : numerator, denominator, 'half-up')
  return safe(negative ? -value : value, __('Çevrilen tutar'))
}

// --- Ödeme koşulu ---------------------------------------------------------------------------

export interface PaymentTermLine {
  /** 10^2 ölçekli yüzde: 5000 = %50,00 */
  readonly percent: number
  readonly days: number
  /** 0: kaydırma yok; 1–31: vade, hesaplanan tarihten sonraki ilk o güne kaydırılır. */
  readonly dayOfMonth: number
}

export function assertPaymentTermLines(lines: readonly PaymentTermLine[]): void {
  if (lines.length === 0) throw new ValidationError(__('Ödeme koşulunun en az bir satırı olmalı.'))
  if (lines.length > 12) throw new ValidationError(__('Ödeme koşulu en çok 12 satır olabilir.'))
  const total = lines.reduce((sum, l) => sum + l.percent, 0)
  if (total !== 10000) {
    throw new ValidationError(__('Satır yüzdelerinin toplamı %100 olmalı (şu an %{total}).', { total: formatAmount(total, 2) }))
  }
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

export function parseIsoDate(text: string): Date {
  const m = ISO_DATE.exec(text)
  const date = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : undefined
  if (!date || date.toISOString().slice(0, 10) !== text) throw new ValidationError(__('Geçersiz tarih: "{text}"', { text }))
  return date
}

export const isoDate = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(text: string, days: number): string {
  const d = parseIsoDate(text)
  d.setUTCDate(d.getUTCDate() + days)
  return isoDate(d)
}

function dueDate(documentDate: string, line: PaymentTermLine): string {
  const base = parseIsoDate(addDays(documentDate, line.days))
  if (line.dayOfMonth === 0) return isoDate(base)
  // Hesaplanan tarih ayın o gününe denk gelmiyorsa, o tarihten sonraki ilk "ayın N'i" seçilir;
  // kısa aylarda ayın son günü kullanılır.
  let year = base.getUTCFullYear()
  let month = base.getUTCMonth()
  for (;;) {
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
    const candidate = new Date(Date.UTC(year, month, Math.min(line.dayOfMonth, last)))
    if (candidate >= base) return isoDate(candidate)
    month += 1
    if (month > 11) {
      month = 0
      year += 1
    }
  }
}

/**
 * Belge tutarını ödeme koşulu satırlarına böler. Parçalar yüzdeye göre yuvarlanır, kuruş
 * farkı son satıra yazılır; parçaların toplamı her zaman belge tutarına eşittir.
 */
export function paymentSchedule(
  documentDate: string,
  amountMinor: number,
  lines: readonly PaymentTermLine[]
): Array<{ dueDate: string; amount: number; percent: number }> {
  assertPaymentTermLines(lines)
  let allocated = 0
  return lines.map((line, i) => {
    const amount =
      i === lines.length - 1
        ? amountMinor - allocated
        : Number(divideRounded(BigInt(amountMinor) * BigInt(line.percent), 10000n, 'half-up'))
    allocated += amount
    return { dueDate: dueDate(documentDate, line), amount, percent: line.percent }
  })
}
