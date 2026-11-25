import db from '@adonisjs/lucid/services/db'
import StockMove from '../models/stock_move.ts'
import StockLocation from '../models/stock_location.ts'
import StockOrderpoint from '../models/stock_orderpoint.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import PurchaseOrder from '../../purchase/models/purchase_order.ts'
import PurchaseOrderLine from '../../purchase/models/purchase_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import purchaseService from '../../purchase/services/purchase_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'

export interface InventoryValuation {
  totalValue: number
  lowStockCount: number
  totalItems: number
}

export interface StockOperationSummary {
  receiptsCount: number
  receiptsQty: number
  deliveriesCount: number
  deliveriesQty: number
  transfersCount: number
  transfersQty: number
}

export interface SystemLocations {
  internal: StockLocation
  customer: StockLocation
  supplier: StockLocation
  adjustment: StockLocation
}

export interface ReorderingResult {
  triggeredCount: number
  createdPurchaseOrders: string[]
  details: Array<{
    productName: string
    currentStock: number
    minQty: number
    orderQty: number
    poRef: string
  }>
}

/**
 * 📦 StockService — Kurumsal Stok & Envanter İş Mantığı Servisi (Odoo Envanter Standardı)
 * Tek Veri Kaynağı (Single Source of Truth) ve Yüksek Performanslı SQL Agregasyonları
 */
export class StockService {
  /**
   * 🏢 Sistem Varsayılan Depo Lokasyonlarını dinamik olarak çözümler (Hardcoded ID riskini önler)
   */
  async getSystemLocations(): Promise<SystemLocations> {
    let internal = await StockLocation.query()
      .where('type', 'internal')
      .where('active', true)
      .first()
    if (!internal) {
      internal = await StockLocation.firstOrCreate(
        { code: 'WH-MAIN' },
        { name: 'Ana Depo (Merkez)', code: 'WH-MAIN', type: 'internal', active: true }
      )
    }

    let customer = await StockLocation.query()
      .where('type', 'customer')
      .where('active', true)
      .first()
    if (!customer) {
      customer = await StockLocation.firstOrCreate(
        { code: 'CUSTOMER-OUT' },
        { name: 'Müşteri Lokasyonu', code: 'CUSTOMER-OUT', type: 'customer', active: true }
      )
    }

    let supplier = await StockLocation.query()
      .where('type', 'supplier')
      .where('active', true)
      .first()
    if (!supplier) {
      supplier = await StockLocation.firstOrCreate(
        { code: 'SUPPLIER-IN' },
        { name: 'Tedarikçi Giriş Lokasyonu', code: 'SUPPLIER-IN', type: 'supplier', active: true }
      )
    }

    let adjustment = await StockLocation.query()
      .where('type', 'transit')
      .where('active', true)
      .first()
    if (!adjustment) {
      adjustment = supplier
    }

    return { internal, customer, supplier, adjustment }
  }

  /**
   * ⚡ Tüm dahili depo ID'lerini döner
   */
  private async getInternalLocationIds(): Promise<number[]> {
    const locations = await StockLocation.query().where('type', 'internal').where('active', true)
    const ids = locations.map((loc) => Number(loc.id))
    if (ids.length === 0) {
      const sysLocs = await this.getSystemLocations()
      return [Number(sysLocs.internal.id)]
    }
    return ids
  }

  /**
   * ⚡ Tüm ürünler için eldeki net stok miktarını yüksek performanslı SQL agregasyonu ile hesaplar.
   */
  async getStockOnHandMap(): Promise<Map<number, number>> {
    const internalIds = await this.getInternalLocationIds()
    const idListStr = internalIds.join(',')

    const result = await db.rawQuery(`
      SELECT 
        product_id,
        COALESCE(SUM(
          CASE 
            WHEN destination_location_id IN (${idListStr}) AND source_location_id NOT IN (${idListStr}) THEN quantity
            WHEN source_location_id IN (${idListStr}) AND destination_location_id NOT IN (${idListStr}) THEN -quantity
            ELSE 0
          END
        ), 0) AS on_hand
      FROM stock_moves
      WHERE status = 'done'
      GROUP BY product_id
    `)

    const rows = (Array.isArray(result) ? result : result.rows || []) as Array<{
      product_id: number | string
      on_hand: number | string
    }>

    const stockMap = new Map<number, number>()
    for (const row of rows) {
      const pId = Number(row.product_id)
      const qty = Number(row.on_hand) || 0
      if (!Number.isNaN(pId)) {
        stockMap.set(pId, qty)
      }
    }

    return stockMap
  }

  /**
   * ⚡ Tek bir ürünün anlık eldeki stok miktarını tek bir SQL sorgusuyla döner
   */
  async getProductStock(productId: number): Promise<number> {
    const cleanId = Number(productId)
    if (!cleanId || Number.isNaN(cleanId)) return 0

    const internalIds = await this.getInternalLocationIds()
    const idListStr = internalIds.join(',')

    const result = await db.rawQuery(
      `
      SELECT 
        COALESCE(SUM(
          CASE 
            WHEN destination_location_id IN (${idListStr}) AND source_location_id NOT IN (${idListStr}) THEN quantity
            WHEN source_location_id IN (${idListStr}) AND destination_location_id NOT IN (${idListStr}) THEN -quantity
            ELSE 0
          END
        ), 0) AS on_hand
      FROM stock_moves
      WHERE status = 'done' AND product_id = ?
    `,
      [cleanId]
    )

    const rows = (Array.isArray(result) ? result : result.rows || []) as Array<{
      on_hand: number | string
    }>
    if (rows.length > 0 && rows[0]?.on_hand !== null && rows[0]?.on_hand !== undefined) {
      return Number(rows[0].on_hand) || 0
    }
    return 0
  }

  /**
   * 📊 Toplam stok envanter maliyet ve değerleme analizini hesaplar
   */
  async getInventoryValuation(): Promise<InventoryValuation> {
    const products = await ProductTemplate.query().where('status', 'active')
    const stockMap = await this.getStockOnHandMap()

    let totalValue = 0
    let lowStockCount = 0
    let totalItems = 0

    for (const product of products) {
      if (product.type === 'service') continue

      const qty = stockMap.get(product.id) || 0
      totalItems += qty
      totalValue += qty * Number(product.cost || product.price || 0)

      if (qty <= 3) {
        lowStockCount++
      }
    }

    return {
      totalValue: roundMoney(totalValue),
      lowStockCount,
      totalItems,
    }
  }

  /**
   * 📊 Odoo Tarzı Operasyonel Giriş / Çıkış / Transfer Özet Analizi (Optimize SQL)
   */
  async getOperationSummary(): Promise<StockOperationSummary> {
    const result = await db.rawQuery(`
      SELECT 
        COUNT(CASE WHEN reference LIKE 'WH/IN%' OR reference LIKE 'INIT%' THEN 1 END) AS receipts_count,
        COALESCE(SUM(CASE WHEN reference LIKE 'WH/IN%' OR reference LIKE 'INIT%' THEN quantity ELSE 0 END), 0) AS receipts_qty,
        COUNT(CASE WHEN reference LIKE 'WH/OUT%' THEN 1 END) AS deliveries_count,
        COALESCE(SUM(CASE WHEN reference LIKE 'WH/OUT%' THEN quantity ELSE 0 END), 0) AS deliveries_qty,
        COUNT(CASE WHEN reference LIKE 'WH/INT%' THEN 1 END) AS transfers_count,
        COALESCE(SUM(CASE WHEN reference LIKE 'WH/INT%' THEN quantity ELSE 0 END), 0) AS transfers_qty
      FROM stock_moves
      WHERE status = 'done'
    `)

    const rows = (Array.isArray(result) ? result : result.rows || []) as Array<{
      receipts_count: number | string
      receipts_qty: number | string
      deliveries_count: number | string
      deliveries_qty: number | string
      transfers_count: number | string
      transfers_qty: number | string
    }>

    const row = rows[0] || {
      receipts_count: 0,
      receipts_qty: 0,
      deliveries_count: 0,
      deliveries_qty: 0,
      transfers_count: 0,
      transfers_qty: 0,
    }

    return {
      receiptsCount: Number(row.receipts_count) || 0,
      receiptsQty: Number(row.receipts_qty) || 0,
      deliveriesCount: Number(row.deliveries_count) || 0,
      deliveriesQty: Number(row.deliveries_qty) || 0,
      transfersCount: Number(row.transfers_count) || 0,
      transfersQty: Number(row.transfers_qty) || 0,
    }
  }

  /**
   * ✍️ Yeni bir stok hareketi kaydeder ve Quant seviyesinde atomik günceller
   */
  async recordMove(
    data: {
      reference: string
      productId: number
      productName: string
      sourceLocationId: number
      destinationLocationId: number
      quantity: number
      lotId?: number | null
      status?: 'draft' | 'pending' | 'done' | 'cancelled'
      isReserved?: boolean
      enforceNoNegativeStock?: boolean
    },
    trx?: import('@adonisjs/lucid/types/database').TransactionClientContract | any
  ): Promise<StockMove> {
    const qty = Number(data.quantity)
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Stok hareket miktarı sıfırdan büyük olmalıdır.')
    }

    const moveStatus = data.status || 'done'

    if (
      moveStatus === 'done' &&
      data.enforceNoNegativeStock &&
      data.sourceLocationId !== data.destinationLocationId
    ) {
      const sourceLoc = await StockLocation.find(
        data.sourceLocationId,
        trx ? { client: trx } : undefined
      )
      if (sourceLoc && (sourceLoc.type === 'internal' || sourceLoc.usage === 'internal')) {
        const stockQuantMod = await import('./stock_quant_service.ts')
        const available = await stockQuantMod.default.getAvailableQuantity(
          data.productId,
          data.sourceLocationId,
          data.lotId ?? null
        )
        if (available < qty) {
          throw new Error(
            `Yetersiz stok! "${data.productName}" için kaynak lokasyonda yalnızca ${available} adet mevcut (Talep: ${qty}).`
          )
        }
      }
    }

    const move = await StockMove.create(
      {
        reference: data.reference,
        productId: data.productId,
        productName: data.productName,
        sourceLocationId: data.sourceLocationId,
        destinationLocationId: data.destinationLocationId,
        quantity: qty,
        lotId: data.lotId || null,
        status: moveStatus,
      },
      trx ? { client: trx } : undefined
    )

    if (moveStatus === 'done') {
      const { default: stockQuantService } = await import('./stock_quant_service.ts')
      await stockQuantService.applyMove(
        {
          productId: data.productId,
          sourceLocationId: data.sourceLocationId,
          destinationLocationId: data.destinationLocationId,
          quantity: data.quantity,
          lotId: data.lotId || null,
          isReserved: data.isReserved,
        },
        trx
      )
    }

    return move
  }

  /**
   * ⚙️ Odoo Reordering Rules Engine: Kritik Stok İkmal Zamanlayıcısı
   * Min-Max stok kurallarını tarar ve otomatik Taslak Satın Alma Siparişi (RFQ) oluşturur.
   */
  async runReorderingRules(): Promise<ReorderingResult> {
    const orderpoints = await StockOrderpoint.query()
      .where('auto_trigger', true)
      .preload('product')
      .preload('supplier')

    const stockMap = await this.getStockOnHandMap()
    const defaultSupplier = await Contact.query().where('is_supplier', true).first()

    const createdPOs = new Set<string>()
    const details: ReorderingResult['details'] = []

    for (const op of orderpoints) {
      if (!op.product) continue

      const currentStock = stockMap.get(op.productId) || 0
      if (currentStock < Number(op.minQty)) {
        // Sipariş miktarını hesapla: (Max - Eldeki) veya Paket Katı
        const needed = Number(op.maxQty) - currentStock
        const mult = Number(op.qtyMultiple) || 1
        const orderQty = Math.ceil(needed / mult) * mult

        const supplierId = op.supplierId || (defaultSupplier ? defaultSupplier.id : 1)
        const unitPrice = Number(op.product.cost) || Number(op.product.price) || 100
        const subtotal = roundMoney(orderQty * unitPrice)

        // İlgili tedarikçi için açık Taslak PO var mı kontrol et veya yeni aç
        let draftPO = await PurchaseOrder.query()
          .where('supplier_id', supplierId)
          .where('status', 'draft')
          .preload('lines')
          .first()

        let poRef = ''
        if (!draftPO) {
          poRef = await purchaseService.generateOrderReference()
          draftPO = await PurchaseOrder.create({
            ref: poRef,
            supplierId,
            orderDate: new Date().toISOString().split('T')[0],
            status: 'draft',
            totalAmount: subtotal,
            notes: `[Otomatik İkmal] Kritik stok seviyesi tetiklendi (${op.product.name} eldeki: ${currentStock} < min: ${op.minQty}).`,
          })
          createdPOs.add(poRef)
        } else {
          poRef = draftPO.ref
          draftPO.totalAmount = roundMoney(Number(draftPO.totalAmount) + subtotal)
          await draftPO.save()
          createdPOs.add(poRef)
        }

        // Satırı ekle
        await PurchaseOrderLine.create({
          purchaseOrderId: draftPO.id,
          productId: op.productId,
          productName: op.product.name,
          qty: orderQty,
          unitPrice,
          subtotal,
        })

        details.push({
          productName: op.product.name,
          currentStock,
          minQty: Number(op.minQty),
          orderQty,
          poRef,
        })

        await audit.log({
          module: 'stock',
          action: 'Otomatik İkmal Tetiklendi',
          summary: `"${op.product.name}" için otomatik ${orderQty} adet satın alma talebi (${poRef}) açıldı.`,
          details: `Eldeki Stok: ${currentStock}, Min Eşik: ${op.minQty}, Max Hedef: ${op.maxQty}`,
          entityType: 'purchase_order',
          entityId: draftPO.id,
        })
      }
    }

    return {
      triggeredCount: details.length,
      createdPurchaseOrders: Array.from(createdPOs),
      details,
    }
  }

  /**
   * 🚚 Çok Kademeli Sevkiyat Rotası (2-Step Logistics Route: Pick + Ship)
   * Depo ➔ Çıkış/Paketleme Alanı (Pick - Ready)
   * Çıkış Alanı ➔ Müşteri (Ship - Waiting)
   */
  async createTwoStepDeliveryRoute(data: {
    productId: number
    productName?: string
    quantity: number
    orderRef: string
    scheduledDate?: string
  }): Promise<{
    pickTransfer: import('../models/stock_transfer.ts').default
    shipTransfer: import('../models/stock_transfer.ts').default
  }> {
    const { default: StockTransfer } = await import('../models/stock_transfer.ts')
    const sysLocs = await this.getSystemLocations()
    const today = data.scheduledDate || new Date().toISOString().split('T')[0]
    const cleanQty = Math.max(1, data.quantity)

    // 1. Pick Transferi (Ana Depo -> Transit/Çıkış Alanı)
    const pickTransfer = await StockTransfer.create({
      reference: `PICK/${data.orderRef}`,
      sourceLocationId: sysLocs.internal.id,
      destLocationId: sysLocs.adjustment.id,
      productId: data.productId,
      quantity: cleanQty,
      status: 'ready',
      stepType: 'pick',
      scheduledDate: today,
      notes: `[2-Step Sevkiyat - Adım 1] ${data.orderRef} siparişinin depodan toplanması.`,
    })

    // 2. Ship Transferi (Çıkış Alanı -> Müşteri - Başlangıçta Pick tamamlanana kadar WAITING durumundadır)
    const shipTransfer = await StockTransfer.create({
      reference: `SHIP/${data.orderRef}`,
      sourceLocationId: sysLocs.adjustment.id,
      destLocationId: sysLocs.customer.id,
      productId: data.productId,
      quantity: cleanQty,
      status: 'waiting',
      stepType: 'ship',
      parentTransferId: pickTransfer.id,
      scheduledDate: today,
      notes: `[2-Step Sevkiyat - Adım 2] ${data.orderRef} siparişinin müşteriye yüklenip sevk edilmesi.`,
    })

    pickTransfer.nextTransferId = shipTransfer.id
    await pickTransfer.save()

    return { pickTransfer, shipTransfer }
  }

  /**
   * 🚚 Dropshipping Sevkiyat Rotası (Doğrudan Tedarikçiden Müşteriye Teslimat)
   * Depoya girmeden Tedarikçi (Supplier) ➔ Müşteri (Customer) stok hareketi kaydeder.
   */
  async createDropshipTransfer(data: {
    productId: number
    productName?: string
    quantity: number
    orderRef: string
    supplierLocationId?: number
    customerLocationId?: number
    scheduledDate?: string
  }): Promise<StockMove> {
    const sysLocs = await this.getSystemLocations()
    const srcId = data.supplierLocationId || sysLocs.supplier.id
    const destId = data.customerLocationId || sysLocs.customer.id

    let pName = (data.productName || '').trim()
    if (!pName) {
      const prod = await ProductTemplate.find(data.productId)
      pName = prod ? prod.name : `Ürün #${data.productId}`
    }

    const move = await this.recordMove({
      reference: `WH/DS/${data.orderRef}`,
      productId: data.productId,
      productName: pName,
      sourceLocationId: srcId,
      destinationLocationId: destId,
      quantity: Math.max(1, data.quantity),
      status: 'done',
    })

    await audit.log({
      module: 'stock',
      action: 'Dropshipping Sevkiyatı Yapıldı',
      summary: `"${pName}" (${data.quantity} adet) doğrudan tedarikçiden müşteriye teslim edildi (${data.orderRef}).`,
      details: `Kaynak: Tedarikçi Lokasyonu ➔ Hedef: Müşteri Lokasyonu`,
      entityType: 'stock_move',
      entityId: move.id,
    })

    return move
  }

  /**
   * ➕ Yeni bir Stok Transferi (Picking) Oluşturur
   */
  async createTransfer(data: {
    sourceLocationId: number
    destLocationId: number
    productId: number
    quantity: number
    reference?: string
    scheduledDate?: string
    lotId?: number | null
    lotName?: string | null
    stepType?: 'direct' | 'pick' | 'ship'
    batchId?: number | null
    notes?: string | null
  }): Promise<import('../models/stock_transfer.ts').default> {
    const { default: StockTransfer } = await import('../models/stock_transfer.ts')
    const ref = data.reference || `TRF-${Date.now().toString().slice(-6)}`
    const today = data.scheduledDate || new Date().toISOString().split('T')[0]

    const transfer = await StockTransfer.create({
      reference: ref,
      sourceLocationId: data.sourceLocationId,
      destLocationId: data.destLocationId,
      productId: data.productId,
      quantity: Math.max(1, data.quantity),
      status: 'ready',
      scheduledDate: today,
      lotId: data.lotId || null,
      lotName: data.lotName || null,
      stepType: data.stepType || 'direct',
      batchId: data.batchId || null,
      notes: data.notes || null,
    })

    return transfer
  }

  /**
   * ⚡ Stok Transferini Doğrular & Sevk Eder (Quality Gate Denetimi ile)
   */
  async validateTransfer(
    transferId: number,
    deliveredQty?: number
  ): Promise<import('../models/stock_transfer.ts').default> {
    const { default: StockTransfer } = await import('../models/stock_transfer.ts')
    const transfer = await StockTransfer.query()
      .where('id', transferId)
      .preload('product')
      .preload('sourceLocation')
      .preload('destLocation')
      .firstOrFail()

    if (transfer.status === 'done') {
      return transfer
    }

    // 🔬 Quality Gate Policy Denetimi (Kalite kontrol noktası varsa PASS kontrolü)
    try {
      const { default: qualityGateService } =
        await import('../../quality/services/quality_gate_service.ts')
      const isReceipt =
        transfer.destLocation?.type === 'internal' && transfer.sourceLocation?.type !== 'internal'
      const opType = isReceipt ? 'receipt' : 'delivery'
      await qualityGateService.enforceTransferGate(transfer.productId, opType)
    } catch (err: any) {
      if (err.name === 'QualityGateBlockedException' || err.message?.includes('Quality Gate')) {
        throw err
      }
      // Quality modülü opsiyonel olabilir veya yüklenmemiş olabilir
    }

    const totalQty = Number(transfer.quantity)
    const finalDelivered =
      deliveredQty !== undefined && deliveredQty > 0 ? Math.min(totalQty, deliveredQty) : totalQty
    const remainingQty = totalQty - finalDelivered
    const today = new Date().toISOString().split('T')[0]

    // 1. StockMove Kaydı
    await this.recordMove({
      reference: transfer.reference,
      productId: transfer.productId,
      productName: transfer.product ? transfer.product.name : 'Ürün',
      sourceLocationId: transfer.sourceLocationId,
      destinationLocationId: transfer.destLocationId,
      quantity: finalDelivered,
      lotId: transfer.lotId,
      status: 'done',
    })

    transfer.quantity = finalDelivered
    transfer.status = 'done'
    transfer.doneDate = today
    await transfer.save()

    // 2. Çok Kademeli Rotalar (Multi-Step Routes)
    if (transfer.nextTransferId) {
      const nextTrf = await StockTransfer.find(transfer.nextTransferId)
      if (nextTrf && nextTrf.status === 'waiting') {
        nextTrf.status = 'ready'
        await nextTrf.save()
      }
    }

    // 3. Backorder
    if (remainingQty > 0) {
      const backorderRef = `${transfer.reference}-BO`
      await StockTransfer.create({
        reference: backorderRef,
        backorderId: transfer.id,
        sourceLocationId: transfer.sourceLocationId,
        destLocationId: transfer.destLocationId,
        productId: transfer.productId,
        quantity: remainingQty,
        lotId: transfer.lotId,
        status: 'ready',
        scheduledDate: transfer.scheduledDate,
        notes: `[Otomatik Backorder] [${transfer.reference}] transferinden kalan ${remainingQty} adet bakiye.`,
      })
    }

    return transfer
  }
}

export default new StockService()
