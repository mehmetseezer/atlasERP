/** Ölçüm değerinin limitlere göre değerlendirilmesi. Saf TypeScript, I/O yok. */
import { __ } from '@atlas/kernel'
import { QTY, parse } from './decimal.ts'

export interface Characteristic {
  readonly kind: string
  readonly lowerLimit?: string | null | undefined
  readonly upperLimit?: string | null | undefined
  readonly choices?: string | null | undefined
  readonly accepted?: string | null | undefined
}

/** "Kırmızı, Mavi; Yeşil" → seçenekler */
export const optionsOf = (text: string | null | undefined): string[] => [...new Set((text ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean))]

/** Geçersiz girdide hata metni; geçerliyse saklanacak değer ve limit sonucu. */
export function evaluate(c: Characteristic, raw: string): { readonly value: string; readonly passed: boolean } | { readonly problem: string } {
  if (c.kind === 'measure') {
    const value = raw.replace(',', '.')
    if (!/^-?\d{1,13}(\.\d{1,4})?$/.test(value)) return { problem: __('en çok 4 ondalıklı sayı girin') }
    const n = parse(value, QTY)
    const low = c.lowerLimit && n < parse(c.lowerLimit, QTY)
    const high = c.upperLimit && n > parse(c.upperLimit, QTY)
    return { value, passed: !low && !high }
  }
  if (c.kind === 'pass_fail') return raw === 'yes' || raw === 'no' ? { value: raw, passed: raw === 'yes' } : { problem: __('uygun ya da uygun değil seçin') }
  return optionsOf(c.choices).includes(raw) ? { value: raw, passed: optionsOf(c.accepted).includes(raw) } : { problem: __('listeden bir değer seçin') }
}
