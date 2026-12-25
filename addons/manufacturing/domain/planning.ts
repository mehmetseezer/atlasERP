/**
 * Üretim hesapları (Modül Kitapçığı manufacturing, iş kuralları 2, 4, 5 ve 9): malzeme ihtiyacı, otomatik tüketim,
 * operasyon süresi ve iş emri maliyeti. Saf fonksiyonlar; miktarlar ölçek 3, reçete girdileri ölçek 4.
 */
import { COST, QTY, divCeil, divRound, max, parse } from './decimal.ts'

const HUNDRED = 100n * 10n ** BigInt(COST)

/** Birimin ondalık basamağına yukarı yuvarlar: adetle tutulan malzemede 10,5 adet 11 olur. */
function ceilTo(numerator: bigint, denominator: bigint, decimals: number): bigint {
  const step = 10n ** BigInt(QTY - Math.min(QTY, Math.max(0, decimals)))
  return divCeil(numerator, denominator * step) * step
}

/** Malzeme ihtiyacı = satır miktarı × (iş emri miktarı / reçete miktarı) × (1 + fire), satırın biriminde. */
export function materialNeed(line: { readonly qty: string; readonly scrapPercent: string }, orderQty: bigint, bomQty: string, decimals: number): bigint {
  return ceilTo(parse(line.qty, COST) * orderQty * (HUNDRED + parse(line.scrapPercent, COST)), parse(bomQty, COST) * HUNDRED, decimals)
}

/** Otomatik tüketim: ilerleme oranında olması gereken tüketimden yapılmış olan düşülür. */
export function backflushQty(required: bigint, consumed: bigint, progress: bigint, planned: bigint, decimals: number): bigint {
  return max(ceilTo(required * progress, planned, decimals) - consumed, 0n)
}

/** Üretim bildirimi planlanan miktarı tolerans yüzdesi kadar aşabilir. */
export const maxOutput = (planned: bigint, tolerancePercent: string): bigint => (planned * (HUNDRED + parse(tolerancePercent, COST))) / HUNDRED

/** Standart süre (dakika, ölçek 2) = (hazırlık + birim süre × miktar) / verimlilik */
export function standardMinutes(op: { readonly setup: string; readonly run: string; readonly efficiency: string }, qty: bigint): bigint {
  const efficiency = parse(op.efficiency, COST)
  return divRound((parse(op.setup, COST) * 10n ** BigInt(QTY) + parse(op.run, COST) * qty) * 10n, efficiency > 0n ? efficiency : HUNDRED)
}

/** İki an arasındaki süre (dakika, ölçek 2) */
export const elapsedMinutes = (from: string, to: string): bigint => divRound(BigInt(Math.max(0, Date.parse(to) - Date.parse(from))), 600n)

/** Süre × saat maliyeti (tutar, ölçek 2) */
export const operationCost = (minutes: bigint, costPerHour: string): bigint => divRound(minutes * parse(costPerHour, COST), 600_000n)

export interface CostParts {
  readonly material: bigint
  readonly operation: bigint
  readonly overhead: bigint
  readonly subcontract: bigint
  readonly total: bigint
}
/** Genel üretim gideri payı işçilik ve makine tutarının yüzdesidir; fason hizmet bu paya girmez. */
export function costParts(material: bigint, operation: bigint, overheadRate: string, subcontract = 0n): CostParts {
  const overhead = divRound(operation * parse(overheadRate, COST), HUNDRED)
  return { material, operation, overhead, subcontract, total: material + operation + overhead + subcontract }
}

/** miktar (ölçek 3) × birim maliyet (ölçek 4) → tutar (ölçek 2) */
export const amountOf = (qty: bigint, unitCost: bigint): bigint => divRound(qty * unitCost, 100_000n)
/** Tutar (ölçek 2) / miktar (ölçek 3) → birim maliyet (ölçek 4) */
export const unitCostOf = (total: bigint, qty: bigint): bigint => (qty > 0n ? divRound(total * 100_000n, qty) : 0n)

/**
 * Reçete döngüsü (iş kuralı 1): mamulün malzemelerinden başlayıp alt reçetelere inilir; mamule dönülürse yol döner.
 * `children` bir ürünün arşivlenmemiş reçetelerindeki malzemelerdir.
 */
export function findCycle(product: string, materials: readonly string[], children: (id: string) => readonly string[]): string[] | undefined {
  const seen = new Set<string>()
  const walk = (id: string, path: string[]): string[] | undefined => {
    if (id === product) return path
    if (seen.has(id)) return undefined
    seen.add(id)
    for (const next of children(id)) {
      const found = walk(next, [...path, next])
      if (found) return found
    }
    return undefined
  }
  for (const id of materials) {
    const found = walk(id, [id])
    if (found) return found
  }
  return undefined
}
