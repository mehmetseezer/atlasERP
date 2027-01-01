/**
 * Seferler: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */
import { Quantity, __ } from '@atlas/kernel'

/** Kuralların gördüğü satır alanları */
export interface TripLineValues {
  readonly kind: 'fuel' | 'toll' | 'allowance' | 'handling' | 'waiting' | 'other'
  readonly description?: string | null | undefined
  readonly amount: string
  readonly paidBy?: string | undefined
}

const sum = (values: ReadonlyArray<string | number | null | undefined>, scale: number) =>
  values
    .reduce<Quantity>((total, v) => total.add(Quantity.parse(String(v || 0), 'toplam', scale)), Quantity.of(0, 'toplam', scale))
    .toDecimalString()

/** Belgede saklanan toplamlar */
export function tripTotals(lines: readonly TripLineValues[]) {
  return {
    amountTotal: sum(lines.map((l) => l.amount), 4),
    carrierExtra: sum(lines.filter((l) => l.paidBy === 'carrier').map((l) => l.amount), 4),
  }
}

/**
 * Belge kesinleşmeden önce çalışır ("satır ister" işaretli düğmeler); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function tripProblems(lines: readonly TripLineValues[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push(__('En az bir satır girin.'))
  return problems
}
