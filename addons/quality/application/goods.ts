/** Belgedeki malın karantina hareketi (iş kuralları 3 ve 7, ADR-0028). */
import { ConflictError, __ } from '@atlas/kernel'
import { localDate, type HandlerContext } from '@atlas/sdk'
import { serialsOf } from '../domain/decision.ts'
import { QTY, parse } from '../domain/decimal.ts'
import type { GoodsSource, GoodsStep, QualityDeps } from './deps.ts'

export interface Goods {
  readonly variantId: string
  readonly warehouseId: string
  readonly qty: string
  readonly lotNo: string
  /** Satır satır seri numaraları; seri takipli olmayan malda boş */
  readonly serials: string
}

/** Hurdada malın stok değeri döner. */
export async function moveGoods(deps: QualityDeps, ctx: HandlerContext, step: GoodsStep, source: GoodsSource, goods: Goods): Promise<string | undefined> {
  if (parse(goods.qty, QTY) === 0n) return undefined
  const stock = deps.s.stock()
  if (!stock) throw new ConflictError(__('Karantina hareketi için stok modülü kurulu olmalı.'))
  if (!goods.warehouseId) throw new ConflictError(__('Malın hangi depoda olduğu bilinmiyor; önce depoyu seçin.'))
  const { tracking } = await deps.s.product(goods.variantId)
  const done = await stock.move(step, source, { variantId: goods.variantId, warehouseId: goods.warehouseId, date: localDate(ctx.now()), qty: goods.qty, ...lotsOf(tracking, goods) })
  return done.value
}

/** Takipli üründe hangi lotun taşınacağı açıkça verilir; stok kendi sırasıyla başka lot seçmesin. */
function lotsOf(tracking: string, goods: Goods) {
  if (tracking === 'none') return {}
  if (tracking === 'serial') {
    const serials = serialsOf(goods.serials)
    if (parse(String(serials.length), QTY) !== parse(goods.qty, QTY)) throw new ConflictError(__('Seri takipli üründe miktar kadar seri numarası gerekir; bu belgede seri numaraları eksik.'))
    return { lots: serials.map((code) => ({ code, qty: '1' })) }
  }
  if (!goods.lotNo) throw new ConflictError(__('Lot takipli üründe lot numarası gerekir.'))
  return { lots: [{ code: goods.lotNo, qty: goods.qty }] }
}
