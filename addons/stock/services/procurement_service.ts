import db from '@adonisjs/lucid/services/db'
import StockOrderpoint from '../models/stock_orderpoint.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import PurchaseOrder from '../../purchase/models/purchase_order.ts'
import PurchaseOrderLine from '../../purchase/models/purchase_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import type Bom from '../../mrp/models/bom.ts'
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

export interface ProcurementDetail {
  productName: string
  route: 'buy' | 'manufacture'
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
  details: ProcurementDetail[]
}

/**
 * ⚙️ ProcurementService - Kurumsal Otomatik İhtiyaç Planlayıcısı (Odoo MRP / Reordering Engine)
 * Sanal Stok (Forecast) formülü: Virtual = OnHand + Incoming(PO+MO) - Outgoing(SO+RawDemand)
 */
export class ProcurementService {
  /**
   * 📊 Tüm ürünlerin Sanal Stok (Forecasted / Virtual Stock) haritasını hesaplar.
   */
  async getForecastedStockMap(): Promise<Map<number, StockForecast>> {
    const forecastMap = new Map<number, StockForecast>()

    // 1. Eldeki Net Stok (On Hand)
    const stockOnHandMap = await stockService.getStockOnHandMap()

    // 2. Beklenen Gelen Satın Alma Siparişleri (Confirmed Purchase Orders)
    const incomingPoRows = await db
      .from('purchase_order_lines')
      .join('purchase_orders', 'purchase_order_lines.purchase_order_id', 'purchase_orders.id')
      .where('purchase_orders.status', 'confirmed')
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
      console.debug('[atlas:procurement] MRP tablosu sorgulanamadı (opsiyonel modül):', (err as Error)?.message)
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
      console.debug('[atlas:procurement] MRP hammadde talepleri sorgulanamadı (opsiyonel modül):', (err as Error)?.message)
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
   * ⚡ Otomatik İhtiyaç Planlayıcısını (Procurement Engine) Çalıştır
   * Sanal stok seviyesi kritik olan ürünler için otomatik Satın Alma (RFQ) veya Üretim Emri (MO) üretir.
   */
  async runReorderingScheduler(): Promise<ProcurementRunResult> {
    const orderpoints = await StockOrderpoint.query()
      .where('auto_trigger', true)
      .preload('product')
      .preload('supplier')

    const forecastMap = await this.getForecastedStockMap()
    const defaultSupplier = await Contact.query().where('is_supplier', true).orderBy('id', 'asc').first()

    const createdPOs = new Set<string>()
    const createdMOs = new Set<string>()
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

        // 🏭 1. Ürün Reçetesi (BOM) var mı kontrol et ➔ ÜRETİM ROTASI (Manufacture)
        let bom: Bom | null = null
        try {
          const { default: Bom } = await import('../../mrp/models/bom.ts')
          bom = await Bom.query().where('product_id', op.productId).preload('lines').first()
        } catch (err) {
          console.debug(`[atlas:procurement] Ürün #${op.productId} için reçete sorgulanamadı:`, (err as Error)?.message)
        }

        const isManufactured = Boolean(bom)

        if (isManufactured && bom) {
          // 🚀 Üretim Emri (Draft MO) Oluştur
          const { default: mrpService } = await import('../../mrp/services/mrp_service.ts')
          const { default: ManufacturingOrder } = await import('../../mrp/models/manufacturing_order.ts')
          const { default: ManufacturingOrderLine } = await import('../../mrp/models/manufacturing_order_line.ts')

          const moRef = await mrpService.generateMoReference()
          const today = new Date().toISOString().split('T')[0]

          await db.transaction(async (trx) => {
            const mo = new ManufacturingOrder()
            mo.useTransaction(trx)
            mo.ref = moRef
            mo.productId = op.productId
            mo.bomId = bom.id
            mo.productQty = orderQty
            mo.orderDate = today
            mo.status = 'draft'
            mo.notes = `[Otomatik İhtiyaç Planlayıcısı] Sanal stok (${forecast.virtual}) < Min Eşik (${minQty}) olduğu için otomatik üretildi.`
            await mo.save()

            if (bom.lines && bom.lines.length > 0) {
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


          createdMOs.add(moRef)

          details.push({
            productName: op.product.name,
            route: 'manufacture',
            onHand: forecast.onHand,
            incoming: forecast.incoming,
            outgoing: forecast.outgoing,
            virtual: forecast.virtual,
            minQty,
            maxQty,
            orderQty,
            reference: moRef,
            actionSummary: `${orderQty} adetlik Üretim Emri (${moRef}) oluşturuldu.`,
          })

          await audit.log({
            module: 'mrp',
            action: 'Otomatik Üretim Emri Tetiklendi',
            summary: `"${op.product.name}" için ${orderQty} adetlik ${moRef} üretim emri açıldı.`,
            details: `Sanal Stok: ${forecast.virtual}, Eldeki: ${forecast.onHand}, Min Eşik: ${minQty}, Max Hedef: ${maxQty}`,
            entityType: 'manufacturing_order',
          })
        } else {
          // 🛒 2. SATIN ALMA ROTASI (Buy / Purchase RFQ)
          const supplierId = op.supplierId || (defaultSupplier ? defaultSupplier.id : 1)
          const unitPrice = Number(op.product.cost) || Number(op.product.price) || 50
          const subtotal = roundMoney(orderQty * unitPrice)

          let draftPO = await PurchaseOrder.query()
            .where('supplier_id', supplierId)
            .where('status', 'draft')
            .preload('lines')
            .first()

          let poRef = ''
          const today = new Date().toISOString().split('T')[0]

          if (!draftPO) {
            poRef = await purchaseService.generateOrderReference()
            draftPO = await PurchaseOrder.create({
              ref: poRef,
              supplierId,
              orderDate: today,
              status: 'draft',
              totalAmount: subtotal,
              notes: `[Otomatik İhtiyaç Planlayıcısı] Sanal stok (${forecast.virtual}) < Min Eşik (${minQty}) uyarısı ile oluşturuldu.`,
            })
          } else {
            poRef = draftPO.ref
            draftPO.totalAmount = roundMoney(Number(draftPO.totalAmount) + subtotal)
            await draftPO.save()
          }

          createdPOs.add(poRef)

          // Kalem ekle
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
            route: 'buy',
            onHand: forecast.onHand,
            incoming: forecast.incoming,
            outgoing: forecast.outgoing,
            virtual: forecast.virtual,
            minQty,
            maxQty,
            orderQty,
            reference: poRef,
            actionSummary: `${orderQty} adetlik Satın Alma Talebi (${poRef}) oluşturuldu.`,
          })

          await audit.log({
            module: 'stock',
            action: 'Otomatik Satın Alma Tetiklendi',
            summary: `"${op.product.name}" için ${orderQty} adetlik ${poRef} satın alma siparişi açıldı.`,
            details: `Sanal Stok: ${forecast.virtual}, Eldeki: ${forecast.onHand}, Min Eşik: ${minQty}, Max Hedef: ${maxQty}`,
            entityType: 'purchase_order',
            entityId: draftPO.id,
          })
        }
      }
    }

    return {
      triggeredCount: details.length,
      createdPurchaseOrders: Array.from(createdPOs),
      createdManufacturingOrders: Array.from(createdMOs),
      details,
    }
  }
}

const procurementService = new ProcurementService()
export default procurementService
