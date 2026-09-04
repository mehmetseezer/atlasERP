import ManufacturingOrder from '../models/manufacturing_order.ts'
import Bom from '../models/bom.ts'
import stockService from '../../stock/services/stock_service.ts'
import StockMove from '../../stock/models/stock_move.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'
import { generateSequence } from '../../../app/utils/sequence.ts'
import {
  DEFAULT_MRP_CONFIG,
  type ManufacturingOrderStatus,
  MANUFACTURING_ORDER_STATUS_DEFINITIONS,
} from '../constants.ts'

export interface MrpStats {
  totalMo: number
  activeMo: number
  doneMo: number
  totalBom: number
}

export class MrpService {
  /**
   * 🔢 Üretim Emri Seri Numarası (MO-2026-0001)
   */
  async generateMoReference(year = new Date().getFullYear(), client?: any): Promise<string> {
    const prefix = DEFAULT_MRP_CONFIG.orderPrefix.replace('-', '')
    return generateSequence(ManufacturingOrder, { prefix, year, padding: 4, client })
  }

  /**
   * 🔢 Reçete Kodu Üretimi (BOM-001)
   */
  async generateBomReference(client?: any): Promise<string> {
    const prefix = DEFAULT_MRP_CONFIG.bomPrefix.replace('-', '')
    return generateSequence(Bom, { prefix, year: false, padding: 3, column: 'code', client })
  }

  /**
   * 📊 Üretim Paneli İstatistikleri (Tekil SQL Agregasyonu)
   */
  async calculateStats(): Promise<MrpStats> {
    const [moStats, bomStats] = await Promise.all([
      db.rawQuery(`
        SELECT
          COUNT(*) as total,
          COUNT(CASE WHEN status IN ('confirmed', 'draft', 'in_progress') THEN 1 END) as active,
          COUNT(CASE WHEN status = 'done' THEN 1 END) as done
        FROM manufacturing_orders
      `),
      db.rawQuery(`SELECT COUNT(*) as total FROM boms`),
    ])

    const moRow = Array.isArray(moStats) ? moStats[0] : moStats.rows?.[0]
    const bomRow = Array.isArray(bomStats) ? bomStats[0] : bomStats.rows?.[0]

    return {
      totalMo: Number(moRow?.total ?? 0),
      activeMo: Number(moRow?.active ?? 0),
      doneMo: Number(moRow?.done ?? 0),
      totalBom: Number(bomRow?.total ?? 0),
    }
  }

  /**
   * ⚙️ Üretimi Gerçekleştir (Hammadde Sarfiyatı Düşüşü + Mamul Stok Girişi)
   */
  async produce(moId: number): Promise<ManufacturingOrder> {
    const mo = await ManufacturingOrder.query()
      .where('id', moId)
      .preload('lines')
      .preload('product')
      .first()

    if (!mo) {
      throw new Error('Üretim emri bulunamadı.')
    }

    if (mo.status === 'done') {
      throw new Error('Bu üretim emri zaten tamamlanmış.')
    }

    if (mo.status === 'cancelled') {
      throw new Error('İptal edilmiş üretim emri üretilemez.')
    }

    // 1. Dinamik Depoları belirle
    const sysLocs = await stockService.getSystemLocations()
    const mainWarehouse = sysLocs.internal
    const outLocationId = sysLocs.customer.id
    const inLocationId = sysLocs.supplier.id

    // 2. Hammadde stok kontrolü
    const stockMap = await stockService.getStockOnHandMap()
    for (const line of mo.lines) {
      const onHand = stockMap.get(line.productId) || 0
      if (onHand < Number(line.plannedQty)) {
        throw new Error(
          `Yetersiz Hammadde Stoğu: "${line.productName}" ürününden depoda ${onHand} adet var, gereken ${line.plannedQty} adet.`
        )
      }
    }

    // 3. Stok hareketlerini transaction içinde uygula
    const now = DateTime.now()

    await db.transaction(async (trx) => {
      // A) Hammadde çıkışları (WH/MO/OUT)
      for (const line of mo.lines) {
        const move = new StockMove()
        move.useTransaction(trx)
        move.productId = line.productId
        move.productName = line.productName
        move.sourceLocationId = mainWarehouse.id
        move.destinationLocationId = outLocationId
        move.quantity = Number(line.plannedQty)
        move.status = 'done'
        move.reference = `${mo.ref} (Sarfiyat)`
        move.scheduledDate = now
        move.doneDate = now
        await move.save()

        line.useTransaction(trx)
        line.consumedQty = Number(line.plannedQty)
        await line.save()
      }

      // B) Mamul giriş hareketi (WH/MO/IN)
      const finishedMove = new StockMove()
      finishedMove.useTransaction(trx)
      finishedMove.productId = mo.productId
      finishedMove.productName = mo.product ? mo.product.name : `Ürün #${mo.productId}`
      finishedMove.sourceLocationId = inLocationId
      finishedMove.destinationLocationId = mainWarehouse.id
      finishedMove.quantity = Number(mo.productQty)
      finishedMove.status = 'done'
      finishedMove.reference = `${mo.ref} (Üretim Tamamlandı)`
      finishedMove.scheduledDate = now
      finishedMove.doneDate = now
      await finishedMove.save()

      // C) MO durumunu done yap
      mo.useTransaction(trx)
      mo.status = 'done'
      await mo.save()
    })

    // 4. Audit Log
    await audit.log({
      module: 'mrp',
      action: 'Üretim Tamamlandı',
      summary: `"${mo.ref}" emriyle ${mo.productQty} adet "${mo.product?.name}" üretildi.`,
      details: `${mo.lines.length} kalem hammadde sarf edildi ve depoya mamul girişi sağlandı.`,
      entityType: 'manufacturing_order',
      entityId: mo.id,
    })

    return mo
  }
}

const mrpService = new MrpService()
export default mrpService
