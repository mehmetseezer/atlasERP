import ManufacturingOrder from '../models/manufacturing_order.ts'
import Bom from '../models/bom.ts'
import stockService from '../../stock/services/stock_service.ts'
import StockLocation from '../../stock/models/stock_location.ts'
import StockMove from '../../stock/models/stock_move.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import { DateTime } from 'luxon'

export class MrpService {
  /**
   * 🔢 Üretim Emri Seri Numarası (MO-2026-0001)
   */
  async generateMoReference(): Promise<string> {
    const currentYear = new Date().getFullYear()
    const lastMo = await ManufacturingOrder.query()
      .whereILike('ref', `MO-${currentYear}-%`)
      .orderBy('id', 'desc')
      .first()

    let nextNumber = 1
    if (lastMo) {
      const parts = lastMo.ref.split('-')
      if (parts.length === 3) {
        const lastNum = parseInt(parts[2], 10)
        if (!isNaN(lastNum)) {
          nextNumber = lastNum + 1
        }
      }
    }

    return `MO-${currentYear}-${String(nextNumber).padStart(4, '0')}`
  }

  /**
   * 🔢 Reçete Kodu Üretimi (BOM-001)
   */
  async generateBomReference(): Promise<string> {
    const lastBom = await Bom.query().orderBy('id', 'desc').first()
    let nextNumber = 1
    if (lastBom && lastBom.code.startsWith('BOM-')) {
      const lastNum = parseInt(lastBom.code.replace('BOM-', ''), 10)
      if (!isNaN(lastNum)) {
        nextNumber = lastNum + 1
      }
    }
    return `BOM-${String(nextNumber).padStart(3, '0')}`
  }

  /**
   * 📊 Üretim Paneli İstatistikleri
   */
  async calculateStats() {
    const [mos, boms] = await Promise.all([
      ManufacturingOrder.all(),
      Bom.all(),
    ])

    const totalMo = mos.length
    const activeMo = mos.filter((m) => m.status === 'confirmed' || m.status === 'draft').length
    const doneMo = mos.filter((m) => m.status === 'done').length
    const totalBom = boms.length

    return {
      totalMo,
      activeMo,
      doneMo,
      totalBom,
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

    // 1. Depoları belirle
    let mainWarehouse = await StockLocation.findBy('type', 'internal')
    if (!mainWarehouse) {
      mainWarehouse = await StockLocation.first()
    }
    if (!mainWarehouse) {
      throw new Error('Sistemde en az bir dahili stok lokasyonu bulunmalıdır.')
    }

    let customerLocation = await StockLocation.findBy('type', 'customer')
    let supplierLocation = await StockLocation.findBy('type', 'supplier')

    const outLocationId = customerLocation ? customerLocation.id : 2
    const inLocationId = supplierLocation ? supplierLocation.id : 3

    // 2. Hammadde stok kontrolü
    const stockMap = await stockService.getStockOnHandMap()
    for (const line of mo.lines) {
      const onHand = stockMap.get(line.productId) || 0
      if (onHand < line.plannedQty) {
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
        line.consumedQty = line.plannedQty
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
