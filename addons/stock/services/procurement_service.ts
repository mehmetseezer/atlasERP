import db from '@adonisjs/lucid/services/db'
import StockOrderpoint from '../models/stock_orderpoint.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import PurchaseOrder from '../../purchase/models/purchase_order.ts'
import PurchaseOrderLine from '../../purchase/models/purchase_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import StockLocation from '../models/stock_location.ts'
import purchaseService from '../../purchase/services/purchase_service.ts'
import stockService from './stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'

export interface StockForecast {
  onHand: number
  incoming: number
  outgoing: number
  virtual: number
}

export type ProcurementRoute = 'buy' | 'manufacture' | 'internal_transfer'

export interface ProcurementRequest {
  productId: number
  locationId?: number | null
  requiredQty: number
  minQty: number
  maxQty: number
  leadDays: number
  supplierId?: number | null
  preferredRoute?: ProcurementRoute
  originReason?: string
}

export interface ProcurementDetail {
  productName: string
  route: ProcurementRoute
  onHand: number
  incoming: number
  outgoing: number
  virtual: number
  minQty: number
  maxQty: number
  orderQty: number
  reference: string
  actionSummary: string
}

export interface ProcurementRunResult {
  triggeredCount: number
  createdPurchaseOrders: string[]
  createdManufacturingOrders: string[]
  createdInternalTransfers: string[]
  details: ProcurementDetail[]
}

/**
 * ⚙️ ProcurementService - Kurumsal Otomatik İhtiyaç Planlayıcısı & Rota Çözümleyicisi (Odoo Reordering Engine)
 * Sanal Stok (Forecast) formülü: Virtual = OnHand + Incoming(PO+MO) - Outgoing(SO+RawDemand)
 * Reordering Rule ➔ Forecast ➔ Procurement Request ➔ Route Resolver ➔ Buy / Manufacture / Transfer
 */
export class ProcurementService {
  /**
   * 📊 Tüm ürünlerin Sanal Stok (Forecasted / Virtual Stock) haritasını hesaplar.
   */
  async getForecastedStockMap(_locationId?: number | null): Promise<Map<number, StockForecast>> {
    const forecastMap = new Map<number, StockForecast>()

    // 1. Eldeki Net Stok (On Hand)
    const stockOnHandMap = await stockService.getStockOnHandMap()

    // 2. Beklenen Gelen Satın Alma Siparişleri (Confirmed Purchase Orders)
    const incomingPoRows = await db
      .from('purchase_order_lines')
      .join('purchase_orders', 'purchase_order_lines.purchase_order_id', 'purchase_orders.id')
      .whereIn('purchase_orders.status', ['draft', 'confirmed'])
      .groupBy('purchase_order_lines.product_id')
      .select('purchase_order_lines.product_id')
      .sum('purchase_order_lines.qty as total_incoming')

    const incomingPoMap = new Map<number, number>()
    for (const row of incomingPoRows) {
      incomingPoMap.set(Number(row.product_id), Number(row.total_incoming || 0))
    }

    // 3. Beklenen Gelen Üretim Emirleri (Draft & Confirmed Manufacturing Orders)
    let incomingMoMap = new Map<number, number>()
    try {
      const incomingMoRows = await db
        .from('manufacturing_orders')
        .whereIn('status', ['draft', 'confirmed'])
        .groupBy('product_id')
        .select('product_id')
        .sum('product_qty as total_producing')

      for (const row of incomingMoRows) {
        incomingMoMap.set(Number(row.product_id), Number(row.total_producing || 0))
      }
    } catch (err) {
      console.debug(
        '[atlas:procurement] MRP tablosu sorgulanamadı (opsiyonel modül):',
        (err as Error)?.message
      )
    }

    // 4. Rezerve Edilmiş Çıkacak Satış Siparişleri (Confirmed Sales Orders)
    const outgoingSoRows = await db
      .from('sales_order_lines')
      .join('sales_orders', 'sales_order_lines.sales_order_id', 'sales_orders.id')
      .where('sales_orders.status', 'confirmed')
      .groupBy('sales_order_lines.product_id')
      .select('sales_order_lines.product_id')
      .sum('sales_order_lines.qty as total_outgoing')

    const outgoingSoMap = new Map<number, number>()
    for (const row of outgoingSoRows) {
      outgoingSoMap.set(Number(row.product_id), Number(row.total_outgoing || 0))
    }

    // 5. Üretim İçin Rezerve Edilmiş Hammadde Talepleri (Draft & Confirmed MO Raw Material Demand)
    let outgoingMoRawMap = new Map<number, number>()
    try {
      const rawDemandRows = await db
        .from('manufacturing_order_lines')
        .join('manufacturing_orders', 'manufacturing_order_lines.mo_id', 'manufacturing_orders.id')
        .whereIn('manufacturing_orders.status', ['draft', 'confirmed'])
        .groupBy('manufacturing_order_lines.product_id')
        .select('manufacturing_order_lines.product_id')
        .sum('manufacturing_order_lines.planned_qty as total_raw_needed')

      for (const row of rawDemandRows) {
        outgoingMoRawMap.set(Number(row.product_id), Number(row.total_raw_needed || 0))
      }
    } catch (err) {
      console.debug(
        '[atlas:procurement] MRP hammadde talepleri sorgulanamadı (opsiyonel modül):',
        (err as Error)?.message
      )
    }

    // Bütün aktif ürünleri topla
    const products = await ProductTemplate.query().where('status', 'active')

    for (const p of products) {
      const onHand = stockOnHandMap.get(p.id) || 0
      const incoming = (incomingPoMap.get(p.id) || 0) + (incomingMoMap.get(p.id) || 0)
      const outgoing = (outgoingSoMap.get(p.id) || 0) + (outgoingMoRawMap.get(p.id) || 0)
      const virtual = onHand + incoming - outgoing

      forecastMap.set(p.id, {
        onHand,
        incoming,
        outgoing,
        virtual,
      })
    }

    return forecastMap
  }

  /**
   * 🧭 Route Resolver: İhtiyaç Talebi (ProcurementRequest) için uygun tedarik rotasını belirler ve yürütür.
   * Modüller arası doğrudan bağımlılığı keserek bağımsız bir tedarik stratejisi uygular.
   */
  async executeProcurement(
    request: ProcurementRequest
  ): Promise<{ route: ProcurementRoute; reference: string; summary: string }> {
    const product = await ProductTemplate.findOrFail(request.productId)

    // 1. Tercih edilen rota yoksa dinamik rota çözümlemesi yap
    let selectedRoute: ProcurementRoute = request.preferredRoute || 'buy'

    if (!request.preferredRoute) {
      // Ürün Reçetesi (BOM) var mı kontrol et -> 'manufacture'
      let hasBom = false
      try {
        const { default: Bom } = await import('../../mrp/models/bom.ts')
        const bomCount = await Bom.query()
          .where('product_id', request.productId)
          .count('* as count')
          .first()
        hasBom = Number(bomCount?.$extras?.count || 0) > 0
      } catch {
        // MRP modülü opsiyonel
      }

      if (hasBom) {
        selectedRoute = 'manufacture'
      } else {
        selectedRoute = 'buy'
      }
    }

    const orderQty = request.requiredQty
    const today = new Date().toISOString().split('T')[0]

    // 🏭 A. ÜRETİM ROTASI (Manufacture)
    if (selectedRoute === 'manufacture') {
      const { default: mrpService } = await import('../../mrp/services/mrp_service.ts')
      const { default: ManufacturingOrder } =
        await import('../../mrp/models/manufacturing_order.ts')
      const { default: ManufacturingOrderLine } =
        await import('../../mrp/models/manufacturing_order_line.ts')
      const { default: Bom } = await import('../../mrp/models/bom.ts')

      const bom = await Bom.query().where('product_id', request.productId).preload('lines').first()
      const moRef = await mrpService.generateMoReference()

      await db.transaction(async (trx) => {
        const mo = new ManufacturingOrder()
        mo.useTransaction(trx)
        mo.ref = moRef
        mo.productId = request.productId
        mo.bomId = bom ? bom.id : null
        mo.productQty = orderQty
        mo.orderDate = today
        mo.status = 'draft'
        mo.notes = request.originReason || `[Procurement Engine] Otomatik Üretim Emri`
        await mo.save()

        if (bom && bom.lines && bom.lines.length > 0) {
          const ratio = orderQty / (Number(bom.productQty) || 1)
          for (const bl of bom.lines) {
            const line = new ManufacturingOrderLine()
            line.useTransaction(trx)
            line.moId = mo.id
            line.productId = bl.productId
            line.productName = bl.productName
            line.plannedQty = Number(bl.qty) * ratio
            line.consumedQty = 0
            await line.save()
          }
        }
      })

      return {
        route: 'manufacture',
        reference: moRef,
        summary: `${orderQty} adetlik Üretim Emri (${moRef}) oluşturuldu.`,
      }
    }

    // 📦 B. DAHİLİ TRANSFER ROTASI (Internal Transfer)
    if (selectedRoute === 'internal_transfer') {
      const centralLocation = await StockLocation.query()
        .where('type', 'internal')
        .orderBy('id', 'asc')
        .first()
      const targetLocationId = request.locationId || (centralLocation ? centralLocation.id : 1)
      const sourceLocationId = centralLocation ? centralLocation.id : 1

      const transfer = await stockService.createTransfer({
        sourceLocationId,
        destLocationId: targetLocationId,
        productId: request.productId,
        quantity: orderQty,
        stepType: 'direct',
        notes: request.originReason || `[Procurement Engine] Depolar Arası İkmal Transferi`,
      })

      return {
        route: 'internal_transfer',
        reference: transfer.reference,
        summary: `${orderQty} adetlik Dahili Transfer (${transfer.reference}) oluşturuldu.`,
      }
    }

    // 🛒 C. SATIN ALMA ROTASI (Buy / Purchase RFQ)
    const defaultSupplier = await Contact.query()
      .where('is_supplier', true)
      .orderBy('id', 'asc')
      .first()
    const supplierId = request.supplierId || (defaultSupplier ? defaultSupplier.id : 1)
    const unitPrice = Number(product.cost) || Number(product.price) || 50
    const subtotal = roundMoney(orderQty * unitPrice)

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
        orderDate: today,
        status: 'draft',
        totalAmount: subtotal,
        notes: request.originReason || `[Procurement Engine] Otomatik Satın Alma Talebi`,
      })
    } else {
      poRef = draftPO.ref
      draftPO.totalAmount = roundMoney(Number(draftPO.totalAmount) + subtotal)
      await draftPO.save()
    }

    // Kalem ekle
    await PurchaseOrderLine.create({
      purchaseOrderId: draftPO.id,
      productId: request.productId,
      productName: product.name,
      qty: orderQty,
      unitPrice,
      subtotal,
    })

    return {
      route: 'buy',
      reference: poRef,
      summary: `${orderQty} adetlik Satın Alma Talebi (${poRef}) oluşturuldu.`,
    }
  }

  /**
   * ⚡ Otomatik İhtiyaç Planlayıcısını (Procurement Engine) Çalıştır
   * Sanal stok seviyesi kritik olan ürünler için RouteResolver üzerinden otomatik sipariş üretir.
   */
  async runReorderingScheduler(): Promise<ProcurementRunResult> {
    const orderpoints = await StockOrderpoint.query()
      .where('auto_trigger', true)
      .preload('product')
      .preload('supplier')

    const forecastMap = await this.getForecastedStockMap()

    const createdPOs = new Set<string>()
    const createdMOs = new Set<string>()
    const createdTransfers = new Set<string>()
    const details: ProcurementDetail[] = []

    for (const op of orderpoints) {
      if (!op.product || op.product.status !== 'active') continue

      const forecast = forecastMap.get(op.productId) || {
        onHand: 0,
        incoming: 0,
        outgoing: 0,
        virtual: 0,
      }

      const minQty = Number(op.minQty) || 0
      const maxQty = Number(op.maxQty) || 0
      const qtyMultiple = Number(op.qtyMultiple) || 1

      // 🔍 Sanal Stok asgari eşiğin altındaysa tetikle!
      if (forecast.virtual < minQty) {
        const rawNeeded = maxQty - forecast.virtual
        const orderQty = Math.max(qtyMultiple, Math.ceil(rawNeeded / qtyMultiple) * qtyMultiple)

        const procRequest: ProcurementRequest = {
          productId: op.productId,
          locationId: op.locationId,
          requiredQty: orderQty,
          minQty,
          maxQty,
          leadDays: op.leadDays,
          supplierId: op.supplierId,
          originReason: `[Reordering Rule #${op.id}] Sanal stok (${forecast.virtual}) < Min Eşik (${minQty})`,
        }

        const execution = await this.executeProcurement(procRequest)

        if (execution.route === 'buy') createdPOs.add(execution.reference)
        if (execution.route === 'manufacture') createdMOs.add(execution.reference)
        if (execution.route === 'internal_transfer') createdTransfers.add(execution.reference)

        details.push({
          productName: op.product.name,
          route: execution.route,
          onHand: forecast.onHand,
          incoming: forecast.incoming,
          outgoing: forecast.outgoing,
          virtual: forecast.virtual,
          minQty,
          maxQty,
          orderQty,
          reference: execution.reference,
          actionSummary: execution.summary,
        })

        await audit.log({
          module: 'stock',
          action: 'Otomatik İhtiyaç Planlaması Yürütüldü',
          summary: `"${op.product.name}" için ${execution.summary}`,
          details: `Sanal Stok: ${forecast.virtual}, Eldeki: ${forecast.onHand}, Min Eşik: ${minQty}, Max Hedef: ${maxQty}`,
          entityType: execution.route === 'buy' ? 'purchase_order' : 'manufacturing_order',
        })
      }
    }

    return {
      triggeredCount: details.length,
      createdPurchaseOrders: Array.from(createdPOs),
      createdManufacturingOrders: Array.from(createdMOs),
      createdInternalTransfers: Array.from(createdTransfers),
      details,
    }
  }
}

const procurementService = new ProcurementService()
export default procurementService
