import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import emitter from '@adonisjs/core/services/emitter'
import '../../../app/events.ts'
import SalesOrder from '../models/sales_order.ts'
import SalesOrderLine from '../models/sales_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import salesService, { type ValidatedOrderLine } from '../services/sales_service.ts'

export default class SalesOrderController {
  /**
   * 📋 Satış Siparişleri Listesi & KPI İstatistikleri
   */
  async index({ view, request }: HttpContext) {
    // 1. Filtre Parametresi
    const searchQuery = request.input('q', '').trim()

    // 2. Sorgu Oluşturma
    let query = SalesOrder.query().preload('customer').preload('lines').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('ref', `%${searchQuery}%`)
          .orWhereHas('customer', (cQuery) => {
            cQuery.whereILike('name', `%${searchQuery}%`).orWhereILike('company', `%${searchQuery}%`)
          })
      })
    }

    // 3. Eşzamanlı Veri Çekme (Siparişler & KPI Servisi)
    const [rawOrders, stats] = await Promise.all([
      query,
      salesService.calculateStats(),
    ])

    // 4. View Verisi Formatlama
    const orders = rawOrders.map((order) => ({
      id: order.id,
      ref: order.ref,
      customer: order.customer
        ? (order.customer.company ? `${order.customer.name} (${order.customer.company})` : order.customer.name)
        : 'Bilinmeyen Müşteri',
      date: order.orderDate,
      total: Number(order.totalAmount) || 0,
      status: order.status,
      itemCount: order.lines.reduce((sum, l) => sum + l.qty, 0),
    }))

    // 5. View Render
    return view.render('sales::list', { orders, stats, searchQuery })
  }

  /**
   * ➕ Yeni Sipariş Formu
   */
  async create({ view }: HttpContext) {
    const [customers, products] = await Promise.all([
      Contact.query().orderBy('name', 'asc'),
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    return view.render('sales::form', {
      order: null,
      customers,
      products,
    })
  }

  /**
   * 💾 Yeni Sipariş Kaydet (İşlem & Satır Yönetimi)
   */
  async store({ request, response, session }: HttpContext) {
    // 1. Form Verisi Alma
    const contactId = request.input('contact_id')
    const orderDate = request.input('order_date') || new Date().toISOString().split('T')[0]
    const notes = request.input('notes')
    const linesInput = request.input('lines', [])

    // 2. Doğrulama
    if (!contactId) {
      session.flash('error', 'Lütfen sipariş için bir müşteri seçin.')
      return response.redirect().back()
    }

    // 3. Kalemleri Doğrulama ve Fiyatlandırma
    const validLines: ValidatedOrderLine[] = []

    if (Array.isArray(linesInput)) {
      for (const line of linesInput) {
        const productId = Number(line.product_id)
        const qty = Number(line.qty) || 1
        const unitPrice = Number(line.unit_price) || 0

        if (productId > 0 && qty > 0) {
          const product = await ProductTemplate.find(productId)
          validLines.push({
            productId,
            productName: product ? product.name : `Ürün #${productId}`,
            qty,
            unitPrice,
            subtotal: qty * unitPrice,
          })
        }
      }
    }

    if (validLines.length === 0) {
      session.flash('error', 'Lütfen siparişe en az bir ürün kalemi ekleyin.')
      return response.redirect().back()
    }

    // 4. Seri No ve Toplam Tutar
    const ref = await salesService.generateOrderReference()
    const totalAmount = validLines.reduce((sum, l) => sum + l.subtotal, 0)

    // 5. Veritabanı Transaction (Güvenli Çoklu Kayıt)
    let createdOrderId = 0
    await db.transaction(async (trx) => {
      const order = new SalesOrder()
      order.useTransaction(trx)
      order.ref = ref
      order.contactId = Number(contactId)
      order.orderDate = orderDate
      order.status = 'draft'
      order.totalAmount = totalAmount
      order.notes = notes ? notes.trim() : null
      await order.save()

      createdOrderId = order.id

      for (const line of validLines) {
        const orderLine = new SalesOrderLine()
        orderLine.useTransaction(trx)
        orderLine.salesOrderId = order.id
        orderLine.productId = line.productId
        orderLine.productName = line.productName
        orderLine.qty = line.qty
        orderLine.unitPrice = line.unitPrice
        orderLine.subtotal = line.subtotal
        await orderLine.save()
      }
    })

    session.flash('success', `"${ref}" referanslı satış siparişi taslak olarak kaydedildi.`)
    return response.redirect(`/sales/${createdOrderId}`)
  }

  /**
   * 🔍 Sipariş Detayı ve Görüntüleme
   */
  async show({ view, params, response, session }: HttpContext) {
    const [order, customers, products] = await Promise.all([
      SalesOrder.query().where('id', params.id).preload('customer').preload('lines').first(),
      Contact.query().orderBy('name', 'asc'),
      ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    if (!order) {
      session.flash('error', 'Sipariş bulunamadı.')
      return response.redirect('/sales')
    }

    const formattedOrder = {
      id: order.id,
      ref: order.ref,
      contactId: order.contactId,
      customer: order.customer ? order.customer.name : 'Bilinmeyen Müşteri',
      customerCompany: order.customer?.company || '',
      date: order.orderDate,
      status: order.status,
      total: Number(order.totalAmount) || 0,
      notes: order.notes,
      lines: order.lines.map((line) => ({
        id: line.id,
        productId: line.productId,
        product: line.productName,
        qty: line.qty,
        unitPrice: Number(line.unitPrice) || 0,
        subtotal: Number(line.subtotal) || 0,
      })),
    }

    return view.render('sales::form', {
      order: formattedOrder,
      customers,
      products,
    })
  }

  /**
   * ✅ Siparişi Onayla (Event Tetikleyerek Depodan Stok Çıkışı Yapar)
   */
  async confirm({ params, response, session }: HttpContext) {
    const order = await SalesOrder.query().where('id', params.id).preload('lines').first()

    if (!order) {
      session.flash('error', 'Onaylanacak sipariş bulunamadı.')
      return response.redirect('/sales')
    }

    if (order.status === 'confirmed' || order.status === 'done') {
      session.flash('info', 'Bu sipariş zaten onaylanmış durumda.')
      return response.redirect(`/sales/${order.id}`)
    }

    order.status = 'confirmed'
    await order.save()

    // ⚡ Addon'lar Arası Event Yayını (Stok Modülü Tarafından Yakalanır)
    await emitter.emit('sales:order_confirmed', {
      orderId: order.id,
      ref: order.ref,
      lines: order.lines.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        qty: l.qty,
      })),
    })

    session.flash('success', `"${order.ref}" siparişi onaylandı ve stok çıkışı yapıldı!`)
    return response.redirect(`/sales/${order.id}`)
  }

  /**
   * ❌ Siparişi İptal Et
   */
  async cancel({ params, response, session }: HttpContext) {
    const order = await SalesOrder.find(params.id)

    if (order) {
      order.status = 'cancelled'
      await order.save()
      session.flash('warning', `"${order.ref}" numaralı sipariş iptal edildi.`)
      return response.redirect(`/sales/${order.id}`)
    }

    return response.redirect('/sales')
  }
}
