import type { HttpContext } from '@adonisjs/core/http'
import Contact from '../../contacts/models/contact.ts'
import SalesOrder from '../models/sales_order.ts'
import Quotation from '../models/quotation.ts'
import SaleSubscription from '../models/sale_subscription.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import salesEnterpriseService from '../services/sales_enterprise_service.ts'

export default class SalesEnterpriseController {
  /**
   * Executive Order-to-Cash Overview (/sales/overview)
   */
  async overview({ view }: HttpContext) {
    const [allOrders, recentOrders, quotations, subscriptions] = await Promise.all([
      SalesOrder.query().preload('lines'),
      SalesOrder.query().preload('customer').orderBy('created_at', 'desc').limit(8),
      Quotation.query().preload('partner').orderBy('created_at', 'desc'),
      SaleSubscription.query().preload('customer').orderBy('created_at', 'desc'),
    ])

    const confirmedOrders = allOrders.filter((o) => o.status === 'confirmed' || o.status === 'done')
    const totalRevenue = confirmedOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0)
    const draftCount = allOrders.filter((o) => o.status === 'draft').length
    const openQuotations = quotations.filter((q) => q.state === 'draft' || q.state === 'sent')
    const quotationPipeline = openQuotations.reduce((s, q) => s + Number(q.amountTotal || 0), 0)

    const activeSubs = subscriptions.filter((s) => s.status === 'active')
    const totalMrr = activeSubs.reduce((s, sub) => s + sub.mrr, 0)
    const totalArr = activeSubs.reduce((s, sub) => s + sub.arr, 0)

    return view.render('sales::overview', {
      kpis: {
        totalRevenue,
        confirmedCount: confirmedOrders.length,
        draftCount,
        openQuotationsCount: openQuotations.length,
        quotationPipeline,
        activeSubsCount: activeSubs.length,
        totalMrr,
        totalArr,
      },
      recentOrders,
      activeSubs: activeSubs.slice(0, 5),
    })
  }

  /**
   * Quotations Hub (/sales/quotations)
   */
  async quotations({ view, request }: HttpContext) {
    const stateFilter = request.input('state', 'all')
    let query = Quotation.query().preload('partner').orderBy('created_at', 'desc')
    if (stateFilter !== 'all') query = query.where('state', stateFilter)

    const [quotations, allQuotes, customers] = await Promise.all([
      query,
      Quotation.query(),
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
    ])

    const counts = {
      all: allQuotes.length,
      draft: allQuotes.filter((q) => q.state === 'draft').length,
      sent: allQuotes.filter((q) => q.state === 'sent').length,
      accepted: allQuotes.filter((q) => q.state === 'accepted').length,
    }

    return view.render('sales::quotations', {
      quotations,
      counts,
      stateFilter,
      customers,
    })
  }

  async storeQuotation({ request, response, session }: HttpContext) {
    const contactId = Number(request.input('contact_id'))
    const amountUntaxed = Number(request.input('amount_untaxed') || 0)
    if (!contactId || amountUntaxed <= 0) {
      session.flash('error', 'Geçerli bir müşteri ve teklif tutarı girin.')
      return response.redirect('/sales/quotations')
    }
    const q = await salesEnterpriseService.createQuickQuotation({
      contactId,
      amountUntaxed,
      taxRate: Number(request.input('tax_rate') ?? 20),
      validityDays: Number(request.input('validity_days') || 15),
      notes: request.input('notes'),
    })
    await audit.log({
      module: 'sales',
      action: 'Satış Teklifi Oluşturuldu',
      summary: `${q.name} teklifi kaydedildi.`,
      entityType: 'quotation',
      entityId: q.id,
    })
    session.flash('success', `${q.name} satış teklifi oluşturuldu.`)
    return response.redirect('/sales/quotations')
  }

  async sendQuotation({ params, response, session }: HttpContext) {
    const q = await Quotation.find(params.id)
    if (q && q.state === 'draft') {
      q.state = 'sent'
      await q.save()
      session.flash('success', `${q.name} müşteriye gönderildi olarak işaretlendi.`)
    }
    return response.redirect('/sales/quotations')
  }

  async convertQuotation({ params, response, session }: HttpContext) {
    const so = await salesEnterpriseService.convertQuotationToSalesOrder(Number(params.id))
    session.flash('success', `Teklif onaylandı ve ${so.ref} satış siparişine dönüştürüldü.`)
    return response.redirect(`/sales/${so.id}`)
  }

  async destroyQuotation({ params, response, session }: HttpContext) {
    const q = await Quotation.find(params.id)
    if (q) {
      await q.delete()
      session.flash('success', `${q.name} teklifi silindi.`)
    }
    return response.redirect('/sales/quotations')
  }

  /**
   * Subscriptions & Recurring Revenue Hub (/sales/subscriptions)
   */
  async subscriptions({ view, request }: HttpContext) {
    const statusFilter = request.input('status', 'all')
    let query = SaleSubscription.query().preload('customer').orderBy('created_at', 'desc')
    if (statusFilter !== 'all') query = query.where('status', statusFilter)

    const [subscriptions, allSubs, customers] = await Promise.all([
      query,
      SaleSubscription.query(),
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
    ])

    const activeSubs = allSubs.filter((s) => s.status === 'active')
    const kpis = {
      activeCount: activeSubs.length,
      mrr: activeSubs.reduce((s, x) => s + x.mrr, 0),
      arr: activeSubs.reduce((s, x) => s + x.arr, 0),
      pausedCount: allSubs.filter((s) => s.status === 'paused').length,
    }
    const counts = {
      all: allSubs.length,
      active: activeSubs.length,
      paused: kpis.pausedCount,
      closed: allSubs.filter((s) => s.status === 'closed').length,
    }

    return view.render('sales::subscriptions', {
      subscriptions,
      counts,
      kpis,
      statusFilter,
      customers,
    })
  }

  async storeSubscription({ request, response, session }: HttpContext) {
    const customerId = Number(request.input('customer_id'))
    const planName = String(request.input('plan_name') || '').trim()
    const amount = Number(request.input('recurring_amount') || 0)
    if (!customerId || !planName || amount <= 0) {
      session.flash('error', 'Müşteri, plan adı ve tutar zorunludur.')
      return response.redirect('/sales/subscriptions')
    }
    const sub = await salesEnterpriseService.createQuickSubscription({
      customerId,
      planName,
      recurringInterval: request.input('recurring_interval') === 'year' ? 'year' : 'month',
      recurringAmount: amount,
      notes: request.input('notes'),
    })
    session.flash('success', `${sub.code} aboneliği aktif edildi.`)
    return response.redirect('/sales/subscriptions')
  }

  async toggleSubscription({ params, response, session }: HttpContext) {
    const sub = await SaleSubscription.find(params.id)
    if (sub) {
      sub.status = sub.status === 'active' ? 'paused' : 'active'
      await sub.save()
      session.flash(
        'success',
        `${sub.code} durumu "${sub.status === 'active' ? 'Aktif' : 'Duraklatıldı'}" yapıldı.`
      )
    }
    return response.redirect('/sales/subscriptions')
  }

  async destroySubscription({ params, response, session }: HttpContext) {
    const sub = await SaleSubscription.find(params.id)
    if (sub) {
      await sub.delete()
      session.flash('success', `${sub.code} aboneliği silindi.`)
    }
    return response.redirect('/sales/subscriptions')
  }

  /**
   * Fulfillment & Invoicing Progress Tracker (/sales/fulfillment)
   */
  async fulfillment({ view }: HttpContext) {
    const orders = await SalesOrder.query()
      .whereIn('status', ['confirmed', 'done'])
      .preload('customer')
      .preload('lines')
      .orderBy('order_date', 'desc')

    const rows = orders.map((o) => {
      const totalQty = o.lines.reduce((s, l) => s + Number(l.qty || l.quantity || 0), 0)
      const deliveredQty = o.lines.reduce(
        (s, l) => s + Number((l as unknown as { deliveredQty?: number }).deliveredQty || 0),
        0
      )
      const invoicedQty = o.lines.reduce(
        (s, l) => s + Number((l as unknown as { invoicedQty?: number }).invoicedQty || 0),
        0
      )
      const deliveryPct =
        totalQty > 0 ? Math.min(100, Math.round((deliveredQty / totalQty) * 100)) : 0
      const invoicePct =
        totalQty > 0 ? Math.min(100, Math.round((invoicedQty / totalQty) * 100)) : 0
      return {
        id: o.id,
        ref: o.ref,
        customerName: o.customer?.name || '—',
        orderDate: o.orderDate,
        totalAmount: Number(o.totalAmount || 0),
        deliveryPct,
        invoicePct,
        isComplete: deliveryPct >= 100 && invoicePct >= 100,
      }
    })

    const kpis = {
      total: rows.length,
      completed: rows.filter((r) => r.isComplete).length,
      pendingDelivery: rows.filter((r) => r.deliveryPct < 100).length,
      pendingInvoice: rows.filter((r) => r.invoicePct < 100).length,
    }

    return view.render('sales::fulfillment', { rows, kpis })
  }
}
