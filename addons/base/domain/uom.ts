import { divideRounded, Quantity, ValidationError, __ } from '@atlas/kernel'

/** 1 birim = numerator / denominator referans birim (tam sayı kesir; float yok). */
export interface UomFactor {
  readonly code: string
  readonly categoryCode: string
  readonly numerator: number
  readonly denominator: number
  /** Sonucun ondalık basamak sayısı. */
  readonly rounding: number
}

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER)

/**
 * Miktarı aynı kategorideki başka bir birime çevirir (Base iş kuralı 5). Hesap bigint ile
 * kesin yapılır ve sonuç hedef birimin ondalık basamağına tek seferde yarım-yukarı yuvarlanır.
 * Kategoriler arası çevrim (adet ↔ kg) ürüne özgüdür ve product modülünde tanımlanır.
 */
export function convertQuantity(
  amount: string,
  from: UomFactor,
  to: UomFactor,
  options: { convertible: boolean }
): Quantity {
  if (from.categoryCode !== to.categoryCode) {
    throw new ValidationError(__('Farklı kategorideki birimler arasında çevrim yapılamaz: {code} → {code2}', { code: from.code, code2: to.code }))
  }
  if (from.code !== to.code && !options.convertible) {
    throw new ValidationError(__('Bu kategorideki birimler arasında genel çevrim yoktur: {code} → {code2}', { code: from.code, code2: to.code }))
  }
  const scale = Math.min(amount.trim().split('.')[1]?.length ?? 0, 9)
  const source = Quantity.parse(amount.trim(), from.code, scale)
  const numerator = BigInt(source.value) * BigInt(from.numerator) * BigInt(to.denominator) * 10n ** BigInt(to.rounding)
  const denominator = BigInt(from.denominator) * BigInt(to.numerator) * 10n ** BigInt(scale)
  const value = divideRounded(numerator, denominator, 'half-up')
  if (value > MAX_SAFE || value < -MAX_SAFE) throw new ValidationError(__('Çevrilen miktar çok büyük.'))
  return Quantity.of(Number(value), to.code, to.rounding)
}
