/**
 * Maliyetlendirme (Modül Kitapçığı stock, iş kuralları 3 ve 7). Saf fonksiyonlar: durum alır,
 * yeni durum ve değerleme tutarlarını döner.
 *
 * Hareketli ağırlıklı ortalama: her girişte ortalama yeniden hesaplanır; çıkış o anki ortalamayla
 * değerlenir. FIFO: çıkış en eski katmandan düşer. LIFO yoktur.
 * Negatif stok: eldekinden fazla çıkış son bilinen maliyetle değerlenir; sonraki giriş, eksiye
 * düşen miktarın maliyet farkını düzeltme tutarı olarak döner.
 */
import { COST, QTY, divRound, min, rescale, valueOf } from './decimal.ts'

export type CostMethod = 'average' | 'fifo'

/** Maliyet durumu: miktar (ölçek 3, eksi olabilir) ve son bilinen / ortalama birim maliyet (ölçek 4). */
export interface CostState {
  readonly qty: bigint
  readonly unitCost: bigint
}

export interface Layer {
  readonly id: string
  readonly qtyRemaining: bigint
  readonly unitCost: bigint
}

export interface ReceiptResult {
  readonly state: CostState
  /** Girişin değeri (miktar × giriş maliyeti, ölçek 2) */
  readonly value: bigint
  /** Eksiye düşmüş miktarın maliyet farkı (ölçek 2; artı: maliyet arttı) */
  readonly correction: bigint
  /** FIFO: yeni katmana kalan miktar (eksi stok kapandıktan sonra) */
  readonly layerQty: bigint
}

/** Giriş: q > 0 miktar, c birim maliyet. */
export function receive(method: CostMethod, s: CostState, q: bigint, c: bigint): ReceiptResult {
  const value = valueOf(q, c)
  const covered = s.qty < 0n ? min(q, -s.qty) : 0n
  const correction = covered ? valueOf(covered, c) - valueOf(covered, s.unitCost) : 0n
  const rest = q - covered
  const qty = s.qty + q
  if (method === 'fifo') return { state: { qty, unitCost: c }, value, correction, layerQty: rest }
  // Ortalama: eksi kısım kapandıktan sonra kalan miktar eldekiyle ağırlıklandırılır.
  const before = s.qty > 0n ? s.qty : 0n
  const unitCost =
    qty > 0n && rest > 0n ? divRound(before * s.unitCost + rest * c, before + rest) : c
  return { state: { qty, unitCost }, value, correction, layerQty: rest }
}

export interface IssueResult {
  readonly state: CostState
  /** Çıkışın değeri (ölçek 2) */
  readonly value: bigint
  /** Çıkışın ağırlıklı birim maliyeti (ölçek 4) */
  readonly unitCost: bigint
  /** FIFO: katmanlardan düşülen miktarlar */
  readonly consumed: ReadonlyArray<{ readonly id: string; readonly qty: bigint }>
}

/** Çıkış: q > 0 miktar. FIFO'da katmanlar eskiden yeniye sıralı verilir. */
export function issue(method: CostMethod, s: CostState, q: bigint, layers: readonly Layer[] = []): IssueResult {
  const qty = s.qty - q
  if (method === 'average') {
    const value = valueOf(q, s.unitCost)
    return { state: { qty, unitCost: s.unitCost }, value, unitCost: s.unitCost, consumed: [] }
  }
  let left = q
  let value = 0n
  let last = s.unitCost
  const consumed: Array<{ id: string; qty: bigint }> = []
  for (const l of layers) {
    if (left === 0n) break
    if (l.qtyRemaining <= 0n) continue
    const take = min(left, l.qtyRemaining)
    value += valueOf(take, l.unitCost)
    consumed.push({ id: l.id, qty: take })
    left -= take
    last = l.unitCost
  }
  // Katman yetmezse (negatif stok) kalan, son bilinen maliyetle.
  if (left > 0n) value += valueOf(left, last)
  const unitCost = divRound(rescale(value, 2, COST + QTY), q)
  return { state: { qty, unitCost: last }, value, unitCost, consumed }
}

export interface RevalueResult {
  readonly state: CostState
  /** Eldeki miktarın değer farkı (ölçek 2): stok değerine */
  readonly inventory: bigint
  /** Tüketilmiş miktarın değer farkı (ölçek 2): maliyet farkına */
  readonly variance: bigint
}

/**
 * Girişin maliyet düzeltmesi (satın alma fiyat farkı, üçlü eşleştirme): girişin `q` miktarı birim
 * başına `delta` değişir; `remaining` kadarı hâlâ eldedir. Ortalamada eldeki değer yeniden
 * ağırlıklandırılır; FIFO'da katman maliyeti çağıran tarafından güncellenir.
 */
export function revalue(method: CostMethod, s: CostState, q: bigint, remaining: bigint, delta: bigint): RevalueResult {
  const left = min(q, remaining > 0n ? remaining : 0n)
  const inventory = valueOf(left, delta)
  const variance = valueOf(q - left, delta)
  if (method === 'fifo' || s.qty <= 0n || left === 0n) return { state: s, inventory, variance }
  const unitCost = divRound(s.qty * s.unitCost + left * delta, s.qty)
  return { state: { qty: s.qty, unitCost }, inventory, variance }
}
