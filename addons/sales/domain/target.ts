/**
 * Satış hedefleri: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */
import { Money, __ } from '@atlas/kernel'

/** Kuralların gördüğü satır alanları */
export interface TargetLineValues {
  readonly month: number
  readonly revenue: string
}

/**
 * Belge kesinleşmeden önce çalışır (her kaydetmede); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function targetProblems(lines: readonly TargetLineValues[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push(__('Yıllık ciro hedefi ya da en az bir ay satırı girin.'))
  const months = lines.map((l) => l.month)
  const repeated = months.find((m, i) => months.indexOf(m) !== i)
  if (repeated) problems.push(__('{repeated}. ay iki kez girilmiş.', { repeated }))
  return problems
}

/** Yıllık hedefi on iki aya böler; kuruş farkı ilk aylara dağılır, toplam yıllık hedefe eşittir. */
export const spreadAnnual = (annual: string): TargetLineValues[] =>
  Money.parse(annual, 'TRY')
    .allocate(Array.from({ length: 12 }, () => 1))
    .map((m, i) => ({ month: i + 1, revenue: m.toDecimalString() }))
