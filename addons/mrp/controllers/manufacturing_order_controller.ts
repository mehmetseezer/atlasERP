import type { HttpContext } from '@adonisjs/core/http'
import ManufacturingOrder from '../models/manufacturing_order.ts'
import ManufacturingOrderLine from '../models/manufacturing_order_line.ts'
import Bom from '../models/bom.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import mrpService from '../services/mrp_service.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import { isManufacturingOrderStatus } from '../constants.ts'

export default class ManufacturingOrderController {
  /**
   * 📊 Üretim Paneli & Genel Bakış
   */
  async overview({ view }: HttpContext) {
    const [stats, recentMos, boms] = await Promise.all([
      mrpService.calculateStats(),
      ManufacturingOrder.query().preload('product').orderBy('id', 'desc').limit(6),
      Bom.query().preload('product').preload('lines').orderBy('id', 'desc').limit(6),
    ])

    return view.render('mrp::overview', {
      stats,
      recentMos,
      boms,
    })
  }

  /**
   * 📋 Üretim Emirleri Listesi & Filtreler
   */
  async index({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const rawStatus = request.input('status', 'all')
    const statusFilter = isManufacturingOrderStatus(rawStatus)
      ? rawStatus
      : rawStatus === 'all'
        ? 'all'
        : null

    let query = ManufacturingOrder.query()
      .preload('product')
      .preload('bom')
      .preload('lines')
      .orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder.whereILike('ref', `%${searchQuery}%`).orWhereHas('product', (pQuery) => {
          pQuery.whereILike('name', `%${searchQuery}%`)
        })
      })
    }

    if (statusFilter && statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    const orders = await query

    return view.render('mrp::mo_list', {
      orders,
      searchQuery,
      statusFilter: statusFilter || 'all',
    })
  }

  /**
   * ➕ Yeni Üretim Emri Formu
   */
  async create({ view }: HttpContext) {
    const [products, boms] = await Promise.all([
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
      Bom.query().preload('lines').orderBy('name', 'asc'),
    ])

    return view.render('mrp::mo_form', {
      order: null,
      products,
      boms,
      stockMap: new Map(),
      auditLogs: [],
    })
  }

  /**
   * 💾 Yeni Üretim Emri Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const productId = Number(request.input('product_id'))
    const bomId = request.input('bom_id') ? Number(request.input('bom_id')) : null
    const productQty = Math.max(1, Number(request.input('product_qty')) || 1)
    const orderDate = request.input('order_date') || new Date().toISOString().split('T')[0]
    const notes = (request.input('notes') || '').trim()

    if (!productId || Number.isNaN(productId) || productId <= 0) {
      session.flash('error', 'Lütfen geçerli bir ürün ve üretim miktarı seçin.')
      return response.redirect().back()
    }

    const product = await ProductTemplate.find(productId)
    if (!product) {
      session.flash('error', 'Seçilen ürün bulunamadı.')
      return response.redirect().back()
    }

    // 🚀 SQLite deadlock önlemi: Reçeteyi transaction öncesinde yükle
    let bom: Bom | null = null
    if (bomId && !Number.isNaN(bomId) && bomId > 0) {
      bom = await Bom.query().where('id', bomId).preload('lines').first()
    }

    let createdMoId = 0
    let createdRef = ''
    await db.transaction(async (trx) => {
      const ref = await mrpService.generateMoReference(undefined, trx)
      createdRef = ref

      const mo = new ManufacturingOrder()
      mo.useTransaction(trx)
      mo.ref = ref
      mo.productId = productId
      mo.bomId = bom ? bom.id : null
      mo.productQty = productQty
      mo.orderDate = orderDate
      mo.status = 'draft'
      mo.notes = notes || null
      await mo.save()

      createdMoId = mo.id

      // Eğer reçete seçildiyse kalemleri otomatik doldur
      if (bom && bom.lines && bom.lines.length > 0) {
        const ratio = productQty / (Number(bom.productQty) || 1)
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

    await audit.log({
      module: 'mrp',
      action: 'Üretim Emri Oluşturuldu',
      summary: `"${createdRef}" üretim emri taslağı açıldı (${productQty} adet ${product.name}).`,
      entityType: 'manufacturing_order',
      entityId: createdMoId,
    })

    session.flash('success', `"${createdRef}" üretim emri başarıyla oluşturuldu.`)
    return response.redirect(`/mrp/orders/${createdMoId}`)
  }

  /**
   * 🔍 Üretim Emri Detayı & Stok Yeterlilik Kontrolü
   */
  async show({ view, params, response, session }: HttpContext) {
    const moId = Number(params.id)
    if (!moId || Number.isNaN(moId) || moId <= 0) {
      session.flash('error', 'Geçersiz üretim emri ID.')
      return response.redirect('/mrp/orders')
    }

    const [order, stockMap, auditLogs] = await Promise.all([
      ManufacturingOrder.query()
        .where('id', moId)
        .preload('product')
        .preload('bom')
        .preload('lines')
        .first(),
      stockService.getStockOnHandMap(),
      audit.getForEntity('manufacturing_order', moId),
    ])

    if (!order) {
      session.flash('error', 'Üretim emri bulunamadı.')
      return response.redirect('/mrp/orders')
    }

    const linesWithStock = order.lines.map((l) => {
      const onHand = stockMap.get(l.productId) || 0
      const isAvailable = onHand >= Number(l.plannedQty)
      return {
        id: l.id,
        productId: l.productId,
        productName: l.productName,
        plannedQty: Number(l.plannedQty),
        consumedQty: Number(l.consumedQty),
        onHand,
        isAvailable,
      }
    })

    const allMaterialsAvailable = linesWithStock.every((l) => l.isAvailable)

    return view.render('mrp::mo_form', {
      order,
      linesWithStock,
      allMaterialsAvailable,
      auditLogs,
    })
  }

  /**
   * ✅ Üretim Emrini Onayla & Hammadde Rezervasyonunu Tetikle
   */
  async confirm({ params, response, session }: HttpContext) {
    const moId = Number(params.id)
    if (!moId || Number.isNaN(moId) || moId <= 0) {
      session.flash('error', 'Geçersiz üretim emri ID.')
      return response.redirect('/mrp/orders')
    }

    try {
      const result = await mrpService.confirm(moId)
      if (result.isWaitingMaterials) {
        session.flash(
          'warning',
          `"${result.mo.ref}" emri onaylandı fakat hammadde yetersizliği nedeniyle "Hammadde Bekliyor" durumuna alındı. Eksikler: ${result.shortages.join(', ')}`
        )
      } else {
        session.flash(
          'success',
          `"${result.mo.ref}" üretim emri onaylandı ve hammaddeler başarıyla rezerve edildi.`
        )
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Üretim emri onaylanırken hata oluştu.'
      session.flash('error', msg)
    }

    return response.redirect(`/mrp/orders/${moId}`)
  }

  /**
   * ⚙️ Üretimi Tamamla (Tüket & Üret)
   */
  async produce({ params, response, session }: HttpContext) {
    const moId = Number(params.id)
    if (!moId || Number.isNaN(moId) || moId <= 0) {
      session.flash('error', 'Geçersiz üretim emri ID.')
      return response.redirect('/mrp/orders')
    }

    try {
      const order = await mrpService.produce(moId)
      session.flash(
        'success',
        `"${order.ref}" üretimi başarıyla tamamlandı! Hammaddeler düşüldü, mamul stoğu artırıldı.`
      )
      return response.redirect(`/mrp/orders/${order.id}`)
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Üretim tamamlanırken hata oluştu.'
      session.flash('error', msg)
      return response.redirect().back()
    }
  }

  /**
   * ❌ Üretim Emrini İptal Et
   */
  async cancel({ params, response, session }: HttpContext) {
    const moId = Number(params.id)
    const order = moId > 0 ? await ManufacturingOrder.find(moId) : null
    if (order && order.canCancel) {
      order.status = 'cancelled'
      await order.save()

      await audit.log({
        module: 'mrp',
        action: 'Üretim Emri İptal Edildi',
        summary: `"${order.ref}" üretim emri iptal edildi.`,
        entityType: 'manufacturing_order',
        entityId: order.id,
      })

      session.flash('warning', `"${order.ref}" üretim emri iptal edildi.`)
    } else {
      session.flash('error', 'Bu üretim emri iptal edilemez.')
    }
    return response.redirect(`/mrp/orders/${params.id}`)
  }

  /**
   * 🖨️ Resmi Üretim / İş Emri A4 Yazdırma & PDF
   */
  async print({ view, params, response, session }: HttpContext) {
    const moId = Number(params.id)
    if (!moId || Number.isNaN(moId) || moId <= 0) {
      session.flash('error', 'Geçersiz üretim emri ID.')
      return response.redirect('/mrp/orders')
    }

    const order = await ManufacturingOrder.query()
      .where('id', moId)
      .preload('product')
      .preload('bom')
      .preload('lines')
      .first()

    if (!order) {
      session.flash('error', 'Üretim emri bulunamadı.')
      return response.redirect('/mrp/orders')
    }

    return view.render('mrp::mo_print', { order })
  }
}
