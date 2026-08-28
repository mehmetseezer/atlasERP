import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import emitter from '@adonisjs/core/services/emitter'
import '../../../app/events.ts'
import SalesOrder from '../models/sales_order.ts'
import SalesOrderLine from '../models/sales_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import salesService, { type ValidatedOrderLine } from '../services/sales_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class SalesOrderController {
  /**
   * 📋 Satış Siparişleri Listesi & Odoo Tarzı Durum Sekmeleri
   */
  async index({ view, request }: HttpContext) {
    const searchQuery = request.input('q', '').trim()
    const statusFilter = request.input('status', 'all') // 'all' | 'draft' | 'confirmed' | 'cancelled'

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

    if (statusFilter && statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    const [rawOrders, stats] = await Promise.all([
      query,
      salesService.calculateStats(),
    ])

    const orders = rawOrders.map((order) => ({
      id: order.id,
      ref: order.ref,
      customer: order.customer
        ? (order.customer.company ? `${order.customer.name} (${order.customer.company})` : order.customer.name)
        : 'Bilinmeyen Müşteri',
      date: order.orderDate,
      total: Number(order.totalAmount) || 0,
      status: order.status,
      itemCount: order.lines.reduce((sum: number, l: any) => sum + l.qty, 0),
    }))

    return view.render('sales::list', {
      orders,
      stats,
      searchQuery,
      statusFilter,
    })
  }

  /**
   * ➕ Yeni Sipariş Formu (Yalnızca Müşterileri ve Satılabilir Ürünleri Listeler)
   */
  async create({ view }: HttpContext) {
    let customers = await Contact.query().where('is_customer', true).orderBy('name', 'asc')
    if (customers.length === 0) {
      customers = await Contact.query().orderBy('name', 'asc')
    }

    let products = await ProductTemplate.query()
      .where('status', 'active')
      .where('can_be_sold', true)
      .orderBy('name', 'asc')

    if (products.length === 0) {
      products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')
    }

    return view.render('sales::form', {
      order: null,
      customers,
      products,
      auditLogs: [],
    })
  }

  /**
   * 💾 Yeni Sipariş Kaydet (İşlem & Satır Yönetimi + Otomatik Audit Log)
   */
  async store({ request, response, session }: HttpContext) {
    const contactId = request.input('contact_id')
    const orderDate = request.input('order_date') || new Date().toISOString().split('T')[0]
    const notes = request.input('notes')
    const linesInput = request.input('lines', [])

    if (!contactId) {
      session.flash('error', 'Lütfen sipariş için bir müşteri seçin.')
      return response.redirect().back()
    }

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

    const ref = await salesService.generateOrderReference()
    const totalAmount = validLines.reduce((sum, l) => sum + l.subtotal, 0)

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

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'sales',
      action: 'Taslak Kaydedildi',
      summary: `${ref} numaralı satış siparişi taslak olarak oluşturuldu.`,
      details: `${validLines.length} kalem ürün, Toplam: ₺${totalAmount.toLocaleString('tr-TR')}`,
      entityType: 'sales_order',
      entityId: createdOrderId,
    })

    session.flash('success', `"${ref}" referanslı satış siparişi taslak olarak kaydedildi.`)
    return response.redirect(`/sales/${createdOrderId}`)
  }

  /**
   * 🔍 Sipariş Detayı, Görüntüleme ve Aktivite Zaman Tüneli
   */
  async show({ view, params, response, session }: HttpContext) {
    const [order, customers, products, auditLogs] = await Promise.all([
      SalesOrder.query().where('id', params.id).preload('customer').preload('lines').first(),
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
      ProductTemplate.query().where('status', 'active').where('can_be_sold', true).orderBy('name', 'asc'),
      audit.getForEntity('sales_order', Number(params.id)),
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
      lines: order.lines.map((line: any) => ({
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
      customers: customers.length ? customers : await Contact.query().orderBy('name', 'asc'),
      products: products.length ? products : await ProductTemplate.query().orderBy('name', 'asc'),
      auditLogs,
    })
  }

  /**
   * ✅ Siparişi Onayla (Event Tetikleyerek Depodan Stok Çıkışı Yapar + Audit Log)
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
      lines: order.lines.map((l: any) => ({
        productId: l.productId,
        productName: l.productName,
        qty: l.qty,
      })),
    })

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'sales',
      action: 'Sipariş Onaylandı',
      summary: `${order.ref} numaralı sipariş onaylandı ve depodan stok çıkışı gerçekleştirildi.`,
      entityType: 'sales_order',
      entityId: order.id,
    })

    session.flash('success', `"${order.ref}" siparişi onaylandı ve stok çıkışı yapıldı!`)
    return response.redirect(`/sales/${order.id}`)
  }

  /**
   * ❌ Siparişi İptal Et + Audit Log
   */
  async cancel({ params, response, session }: HttpContext) {
    const order = await SalesOrder.find(params.id)

    if (order) {
      order.status = 'cancelled'
      await order.save()

      // 📜 Çekirdek Loglama
      await audit.log({
        module: 'sales',
        action: 'Sipariş İptal Edildi',
        summary: `${order.ref} numaralı sipariş iptal edildi.`,
        entityType: 'sales_order',
        entityId: order.id,
      })

      session.flash('warning', `"${order.ref}" numaralı sipariş iptal edildi.`)
      return response.redirect(`/sales/${order.id}`)
    }

    return response.redirect('/sales')
  }
}
