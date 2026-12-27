/**
 * Fırsatlar: satır ve belge kuralları (üreten: atlas make:entity). Saf TypeScript, I/O yok.
 * İskonto, vergi, maliyet ve denge kuralı buraya yazılır; kaydetme ve durum geçişi bu işlevleri çağırır.
 */
import { computeLine, Quantity, ratio, UnitPrice, __ } from '@atlas/kernel'

/** Kuralların gördüğü satır alanları */
export interface OpportunityLineValues {
  readonly variantId: string
  readonly qty: string
  readonly unitPrice: string
  /** Kayıtlı satırda saklanan tutar */
  readonly amount?: string | undefined
}

/**
 * Tutar: Miktar × Tahmini fiyat, kuruşa yarıma yuvarlanır (çekirdeğin satır kuralı).
 * İskonto için `discount`, vergi için `taxRate` oranı verin; vergi dahil tutar `payable` alanındadır.
 * Para birimi yalnızca kuruş basamağını belirler.
 */
export function opportunityLineAmount(line: OpportunityLineValues): string {
  return computeLine({
    quantity: Quantity.parse(line.qty, 'miktar', 4),
    unitPrice: UnitPrice.parse(line.unitPrice, 'TRY'),
    taxRate: ratio(0),
  }).net.toDecimalString()
}

const sum = (values: ReadonlyArray<string | number | null | undefined>, scale: number) =>
  values
    .reduce<Quantity>((total, v) => total.add(Quantity.parse(String(v || 0), 'toplam', scale)), Quantity.of(0, 'toplam', scale))
    .toDecimalString()

/** Belgede saklanan toplamlar */
export function opportunityTotals(lines: readonly OpportunityLineValues[]) {
  return {
    amountTotal: sum(lines.map((l) => l.amount ?? opportunityLineAmount(l)), 2),
  }
}

/**
 * Belge kesinleşmeden önce çalışır ("satır ister" işaretli düğmeler); boş liste belgenin uygun olduğunu söyler.
 * Denge (borç = alacak) ya da en az tutar gibi kurallar buraya eklenir.
 */
export function opportunityProblems(lines: readonly OpportunityLineValues[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push(__('En az bir satır girin.'))
  return problems
}
