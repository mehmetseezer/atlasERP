import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import emitter from '@adonisjs/core/services/emitter'
import '../../../app/events.ts'
import SalesOrder from '../models/sales_order.ts'
import SalesOrderLine from '../models/sales_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import ProductTemplate from '../../product/models/product_template.ts'

export default class SalesOrderController {
  /**
   * Satış siparişleri listesi
   */
  async index({ view, request }: HttpContext) {
    const q = request.input('q', '').trim()

    let query = SalesOrder.query().preload('customer').preload('lines').orderBy('id', 'desc')

    if (q) {
      query = query.where((builder) => {
        builder
          .whereILike('ref', `%${q}%`)
          .orWhereHas('customer', (cQuery) => {
            cQuery.whereILike('name', `%${q}%`).orWhereILike('company', `%${q}%`)
          })
      })
    }

    const rawOrders = await query

    const orders = rawOrders.map((o) => ({
      id: o.id,
      ref: o.ref,
      customer: o.customer ? (o.customer.company ? `${o.customer.name} (${o.customer.company})` : o.customer.name) : 'Bilinmeyen Müşteri',
      date: o.orderDate,
      total: Number(o.totalAmount) || 0,
      status: o.status,
      itemCount: o.lines.reduce((sum, l) => sum + l.qty, 0),
    }))

    // Real KPI Stats
    const allOrders = await SalesOrder.all()
    const stats = {
      draft: allOrders.filter((o) => o.status === 'draft').length,
      confirmed: allOrders.filter((o) => o.status === 'confirmed' || o.status === 'done').length,
      totalRevenue: allOrders
        .filter((o) => o.status === 'confirmed' || o.status === 'done')
        .reduce((sum, o) => sum + Number(o.totalAmount || 0), 0),
    }

    return view.render('sales::list', { orders, stats, searchQuery: q })
  }

  /**
   * Yeni satış siparişi formu
   */
  async create({ view }: HttpContext) {
    const customers = await Contact.query().orderBy('name', 'asc')
    const products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')

    return view.render('sales::form', {
      order: null,
      customers,
      products,
    })
  }

  /**
   * Yeni sipariş kaydet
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

    // Normalize lines (array of { product_id, qty, unit_price })
    const validLines: Array<{ productId: number; productName: string; qty: number; unitPrice: number; subtotal: number }> = []

    // If submitted as array of objects or individual arrays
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

    // Generate unique reference number (SO-2026-0001)
    const latestOrder = await SalesOrder.query().orderBy('id', 'desc').first()
    const nextNum = (latestOrder ? latestOrder.id + 1 : 1).toString().padStart(4, '0')
    const ref = `SO-${new Date().getFullYear()}-${nextNum}`

    const totalAmount = validLines.reduce((sum, l) => sum + l.subtotal, 0)

    // Save with transaction
    let orderId: number = 0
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

      orderId = order.id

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

    session.flash('success', `${ref} referanslı satış siparişi taslak olarak kaydedildi.`)
    return response.redirect(`/sales/${orderId}`)
  }

  /**
   * Sipariş detayı ve durumu
   */
  async show({ view, params, response, session }: HttpContext) {
    const order = await SalesOrder.query()
      .where('id', params.id)
      .preload('customer')
      .preload('lines')
      .first()

    if (!order) {
      session.flash('error', 'Sipariş bulunamadı.')
      return response.redirect('/sales')
    }

    const customers = await Contact.query().orderBy('name', 'asc')
    const products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')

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
      lines: order.lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        product: l.productName,
        qty: l.qty,
        unitPrice: Number(l.unitPrice) || 0,
        subtotal: Number(l.subtotal) || 0,
      })),
    }

    return view.render('sales::form', {
      order: formattedOrder,
      customers,
      products,
    })
  }

  /**
   * Siparişi Onayla (Event tetikler -> Stoktan otomatik düşüş)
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

    // ⚡ Trigger inter-addon event to execute stock movement
    await emitter.emit('sales:order_confirmed', {
      orderId: order.id,
      ref: order.ref,
      lines: order.lines.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        qty: l.qty,
      })),
    })

    session.flash('success', `${order.ref} numaralı sipariş onaylandı ve ürünlerin stok çıkışı gerçekleştirildi!`)
    return response.redirect(`/sales/${order.id}`)
  }

  /**
   * Siparişi İptal Et
   */
  async cancel({ params, response, session }: HttpContext) {
    const order = await SalesOrder.find(params.id)

    if (order) {
      order.status = 'cancelled'
      await order.save()
      session.flash('warning', `${order.ref} numaralı sipariş iptal edildi.`)
      return response.redirect(`/sales/${order.id}`)
    }

    return response.redirect('/sales')
  }
}
