import ManufacturingOrder from '../models/manufacturing_order.ts'
import Bom from '../models/bom.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { DEFAULT_MRP_CONFIG } from '../constants.ts'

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
   * ✅ Üretim Emrini Onayla & Odoo Standartlarında Hammadde Rezervasyonu Yap
   */
  async confirm(
    moId: number
  ): Promise<{ mo: ManufacturingOrder; isWaitingMaterials: boolean; shortages: string[] }> {
    const mo = await ManufacturingOrder.query()
      .where('id', moId)
      .preload('lines')
      .preload('product')
      .first()

    if (!mo) {
      throw new Error('Üretim emri bulunamadı.')
    }

    if (mo.isClosed) {
      throw new Error('Kapatılmış veya tamamlanmış üretim emri tekrar onaylanamaz.')
    }

    const sysLocs = await stockService.getSystemLocations()
    const mainWarehouse = sysLocs.internal
    const { default: stockQuantService } =
      await import('../../stock/services/stock_quant_service.ts')

    const shortages: string[] = []

    // 1. Her bir bileşen için atomik kullanılabilir stok kontrolü
    for (const line of mo.lines) {
      const available = await stockQuantService.getAvailableQuantity(
        line.productId,
        mainWarehouse.id
      )
      const needed = Number(line.plannedQty)

      if (available < needed) {
        shortages.push(`${line.productName} (Mevcut: ${available}, Gereken: ${needed})`)
      }
    }

    const isWaitingMaterials = shortages.length > 0

    if (isWaitingMaterials) {
      mo.status = 'waiting_materials'
      await mo.save()

      await audit.log({
        module: 'mrp',
        action: 'Hammadde Bekliyor',
        summary: `"${mo.ref}" üretim emri hammadde yetersizliği sebebiyle beklemeye alındı.`,
        details: `Eksik Bileşenler: ${shortages.join('; ')}`,
        entityType: 'manufacturing_order',
        entityId: mo.id,
      })
    } else {
      // 2. Tüm hammaddeler tam ise atomik olarak rezerve et
      for (const line of mo.lines) {
        await stockQuantService.reserve(line.productId, mainWarehouse.id, Number(line.plannedQty))
      }

      mo.status = 'confirmed'
      await mo.save()

      await audit.log({
        module: 'mrp',
        action: 'Üretim Emri Onaylandı & Rezerve Edildi',
        summary: `"${mo.ref}" üretim emri onaylandı ve ${mo.lines.length} kalem hammadde rezerve edildi.`,
        entityType: 'manufacturing_order',
        entityId: mo.id,
      })
    }

    return { mo, isWaitingMaterials, shortages }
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

    // 2. Hammadde stok kontrolü (StockQuantService & StockMove Map)
    const { default: stockQuantService } =
      await import('../../stock/services/stock_quant_service.ts')
    const stockMap = await stockService.getStockOnHandMap()

    for (const line of mo.lines) {
      const quantOnHand = await stockQuantService.getOnHandQuantity(
        line.productId,
        mainWarehouse.id
      )
      const mapOnHand = stockMap.get(line.productId) || 0
      const onHand = Math.max(quantOnHand, mapOnHand)

      if (onHand < Number(line.plannedQty)) {
        throw new Error(
          `Yetersiz Hammadde Stoğu: "${line.productName}" ürününden depoda ${onHand} adet var, gereken ${line.plannedQty} adet.`
        )
      }
    }

    // 3. Stok hareketlerini transaction içinde uygula
    await db.transaction(async (trx) => {
      // A) Hammadde çıkışları (WH/MO/OUT) ve atomik quant güncellemesi
      for (const line of mo.lines) {
        await stockService.recordMove(
          {
            reference: `${mo.ref} (Sarfiyat)`,
            productId: line.productId,
            productName: line.productName,
            sourceLocationId: mainWarehouse.id,
            destinationLocationId: outLocationId,
            quantity: Number(line.plannedQty),
            status: 'done',
            isReserved: true,
          },
          trx
        )

        line.useTransaction(trx)
        line.consumedQty = Number(line.plannedQty)
        await line.save()
      }

      // B) Mamul giriş hareketi (WH/MO/IN) ve atomik quant girişi
      await stockService.recordMove(
        {
          reference: `${mo.ref} (Üretim Tamamlandı)`,
          productId: mo.productId,
          productName: mo.product ? mo.product.name : `Ürün #${mo.productId}`,
          sourceLocationId: inLocationId,
          destinationLocationId: mainWarehouse.id,
          quantity: Number(mo.productQty),
          status: 'done',
        },
        trx
      )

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

  /**
   * 📦 Phantom / Satış Kiti Reçete Çözümleyici (Kit BoM Explosion)
   * Eğer ürünün type === 'kit' veya 'phantom' olan bir reçetesi varsa,
   * alt bileşenlerini çarpanlarıyla hesaplayarak döner. Yoksa ürünün kendisini döner.
   */
  async explodeKitComponents(
    productId: number,
    quantity: number
  ): Promise<{
    isKit: boolean
    components: Array<{
      productId: number
      productName: string
      qty: number
      bomId: number
      isKit: boolean
    }>
  }> {
    const kitBom = await Bom.query()
      .where('productId', productId)
      .whereIn('type', ['kit', 'phantom'])
      .preload('lines', (q) => q.preload('product'))
      .first()

    if (!kitBom || kitBom.lines.length === 0) {
      return {
        isKit: false,
        components: [
          {
            productId,
            productName: '',
            qty: quantity,
            bomId: 0,
            isKit: false,
          },
        ],
      }
    }

    const baseQty = Number(kitBom.productQty) || 1
    const multiplier = quantity / baseQty

    const components = kitBom.lines.map((line) => ({
      productId: line.productId,
      productName: line.product ? line.product.name : `Bileşen #${line.productId}`,
      qty: Number(line.qty) * multiplier,
      bomId: kitBom.id,
      isKit: true,
    }))

    return { isKit: true, components }
  }

  /**
   * 🏭 Odoo OEE & İş Merkezi Verimlilik Analizi (Overall Equipment Effectiveness)
   * Availability (%) * Performance (%) * Quality (%)
   */
  async calculateWorkcenterOee(workcenterId: number): Promise<{
    workcenterId: number
    workcenterName: string
    availability: number
    performance: number
    quality: number
    oee: number
    totalPlannedMinutes: number
    totalActualMinutes: number
    totalDowntimeMinutes: number
    passedChecks: number
    totalChecks: number
  }> {
    const { default: MrpWorkcenter } = await import('../models/mrp_workcenter.ts')
    const wc = await MrpWorkcenter.find(workcenterId)
    if (!wc) {
      throw new Error('İş merkezi bulunamadı.')
    }

    // 1. Operasyon süreleri
    const opResult = await db.rawQuery(
      `SELECT 
        COALESCE(SUM(planned_duration), 0) as planned_minutes,
        COALESCE(SUM(actual_duration), 0) as actual_minutes
       FROM manufacturing_order_operations
       WHERE workcenter_id = ?`,
      [workcenterId]
    )
    const opRow = Array.isArray(opResult) ? opResult[0] : opResult.rows?.[0]
    const totalPlannedMinutes = Number(opRow?.planned_minutes ?? 0)
    const totalActualMinutes = Number(opRow?.actual_minutes ?? 0)

    // 2. Bakım / Duruş süresi
    const mntResult = await db.rawQuery(
      `SELECT COALESCE(SUM(duration_hours), 0) as downtime_hours
       FROM maintenance_requests
       WHERE workcenter_id = ?`,
      [workcenterId]
    )
    const mntRow = Array.isArray(mntResult) ? mntResult[0] : mntResult.rows?.[0]
    const totalDowntimeMinutes = Number(mntRow?.downtime_hours ?? 0) * 60

    // 3. Availability Hesabı: Gerçek Çalışma / (Gerçek Çalışma + Duruş)
    const totalOperatingTime = totalActualMinutes + totalDowntimeMinutes
    let availability = 100
    if (totalOperatingTime > 0) {
      availability = Math.min(
        100,
        Math.round((totalActualMinutes / totalOperatingTime) * 10000) / 100
      )
    }

    // 4. Performance Hesabı: Planlanan Süre / Gerçek Süre
    let performance = 100
    if (totalActualMinutes > 0) {
      performance = Math.min(
        100,
        Math.round((totalPlannedMinutes / totalActualMinutes) * 10000) / 100
      )
    }

    // 5. Quality Hesabı: Kalite Kontrol Geçiş Oranı
    const qcResult = await db.rawQuery(
      `SELECT 
        COUNT(*) as total_checks,
        COUNT(CASE WHEN qc.status IN ('pass', 'passed') THEN 1 END) as passed_checks
       FROM quality_checks qc
       INNER JOIN manufacturing_order_operations moo ON moo.mo_id = qc.mo_id
       WHERE moo.workcenter_id = ?`,
      [workcenterId]
    )
    const qcRow = Array.isArray(qcResult) ? qcResult[0] : qcResult.rows?.[0]
    const totalChecks = Number(qcRow?.total_checks ?? 0)
    const passedChecks = Number(qcRow?.passed_checks ?? 0)

    let quality = 100
    if (totalChecks > 0) {
      quality = Math.min(100, Math.round((passedChecks / totalChecks) * 10000) / 100)
    }

    // 6. OEE = (Availability * Performance * Quality) / 10000
    const oee = Math.round(((availability * performance * quality) / 10000) * 100) / 100

    return {
      workcenterId: wc.id,
      workcenterName: wc.name,
      availability,
      performance,
      quality,
      oee,
      totalPlannedMinutes,
      totalActualMinutes,
      totalDowntimeMinutes,
      passedChecks,
      totalChecks,
    }
  }
}

const mrpService = new MrpService()
export default mrpService
