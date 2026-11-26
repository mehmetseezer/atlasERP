import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import emitter from '@adonisjs/core/services/emitter'
import '../../../app/events.ts'
import SalesOrder from '../models/sales_order.ts'
import SalesOrderLine from '../models/sales_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import salesService, { type ValidatedOrderLine } from '../services/sales_service.ts'
import stockService from '../../stock/services/stock_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import Currency from '../../base/models/currency.ts'
import currencyService from '../../base/services/currency_service.ts'
import { SYSTEM_DEFAULTS } from '../../base/constants.ts'
import { salesOrderService } from '../services/sales_order_service.ts'
import { SalesOrderStateMachine } from '../domain/sales_order_state_machine.ts'
import { isSalesOrderStatus, getSalesOrderStatusMeta } from '../constants.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'

export default class SalesOrderController {
  /**
   * 📋 Satış Siparişleri Listesi & Odoo Tarzı Durum Sekmeleri
   */
  async index({ view, request, response }: HttpContext) {
    const searchQuery = request.input('q', '').trim()
    const statusParam = request.input('status', 'all')
    const statusFilter = isSalesOrderStatus(statusParam) ? statusParam : 'all'

    let query = SalesOrder.query()
      .preload('customer')
      .preload('currency')
      .preload('lines')
      .orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder.whereILike('ref', `%${searchQuery}%`).orWhereHas('customer', (cQuery) => {
          cQuery.whereILike('name', `%${searchQuery}%`).orWhereILike('company', `%${searchQuery}%`)
        })
      })
    }

    if (statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    if (request.input('export') === 'csv') {
      const [allOrders, baseCurrency] = await Promise.all([
        query,
        currencyService.getBaseCurrency(),
      ])
      return sendCsvExport(
        response,
        'satis_siparisleri',
        [
          { header: 'Referans', value: (o) => o.ref },
          {
            header: 'Müşteri',
            value: (o) =>
              o.customer
                ? o.customer.company
                  ? `${o.customer.name} (${o.customer.company})`
                  : o.customer.name
                : 'Bilinmeyen Müşteri',
          },
          { header: 'Tarih', value: (o) => o.orderDate },
          { header: 'Para Birimi', value: (o) => (o.currency || baseCurrency).code },
          { header: 'Toplam Tutar', value: (o) => Number(o.totalAmount) || 0 },
          { header: 'Durum', value: (o) => o.status },
        ],
        allOrders
      )
    }

    const [paginatedOrders, stats, baseCurrency] = await Promise.all([
      paginateQuery(query, parsePagination(request)),
      salesService.calculateStats(),
      currencyService.getBaseCurrency(),
    ])

    const orders = paginatedOrders.data.map((order) => {
      const curr = order.currency || baseCurrency
      return {
        id: order.id,
        ref: order.ref,
        customer: order.customer
          ? order.customer.company
            ? `${order.customer.name} (${order.customer.company})`
            : order.customer.name
          : 'Bilinmeyen Müşteri',
        date: order.orderDate,
        total: Number(order.totalAmount) || 0,
        totalCurrency: Number(order.amountTotalCurrency) || Number(order.totalAmount) || 0,
        currencyCode: curr.code,
        currencySymbol: curr.symbol,
        currencyPosition: curr.position,
        currencyRate: Number(order.currencyRate) || Number(curr.rate) || 1.0,
        status: order.status,
        statusMeta: getSalesOrderStatusMeta(order.status),
        itemCount: order.lines
          ? order.lines.reduce((sum: number, l) => sum + (Number(l.qty) || 0), 0)
          : 0,
      }
    })

    return view.render('sales::list', {
      orders,
      pagination: paginatedOrders.meta,
      stats,
      searchQuery,
      statusFilter,
    })
  }

  /**
   * ➕ Yeni Sipariş Formu (Müşterileri ve Anlık Stok Bilgili Ürünleri Listeler)
   */
  async create({ view }: HttpContext) {
    let [customers, rawProducts, stockMap, currencies, baseCurrency] = await Promise.all([
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
      ProductTemplate.query()
        .where('status', 'active')
        .where('can_be_sold', true)
        .orderBy('name', 'asc'),
      stockService.getStockOnHandMap(),
      currencyService.getActiveCurrencies(),
      currencyService.getBaseCurrency(),
    ])

    if (customers.length === 0) {
      customers = await Contact.query().orderBy('name', 'asc')
    }

    if (rawProducts.length === 0) {
      rawProducts = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')
    }

    const products = rawProducts.map((p) => ({
      id: p.id,
      name: p.name,
      price: Number(p.price) || 0,
      cost: Number(p.cost) || 0,
      internalRef: p.internalRef,
      type: p.type || 'storable',
      stock: p.type === 'service' ? null : stockMap.get(p.id) || 0,
    }))

    return view.render('sales::form', {
      order: null,
      customers,
      products,
      currencies,
      baseCurrency,
      auditLogs: [],
    })
  }

  /**
   * 💾 Yeni Sipariş Kaydet (İşlem & Satır Yönetimi + Otomatik Audit Log)
   */
  async store({ request, response, session }: HttpContext) {
    const rawContactId = Number(request.input('contact_id'))
    const orderDate = request.input('order_date') || new Date().toISOString().split('T')[0]
    const notes = request.input('notes')
    const linesInput = request.input('lines', [])
    const currencyId = Number(request.input('currency_id')) || null
    let currencyRate = Math.max(0.0001, Number(request.input('currency_rate')) || 1.0)

    if (!rawContactId || Number.isNaN(rawContactId)) {
      session.flash('error', 'Lütfen sipariş için geçerli bir müşteri seçin.')
      return response.redirect().back()
    }

    let currency = currencyId
      ? await Currency.find(currencyId)
      : await currencyService.getBaseCurrency()
    if (!currency) {
      currency = await currencyService.getBaseCurrency()
    }

    if (currency.isBase) {
      currencyRate = 1.0
    }

    const validLines: ValidatedOrderLine[] = []

    if (Array.isArray(linesInput) && linesInput.length > 0) {
      const productIds = linesInput
        .map((l) => Number(l.product_id))
        .filter((id) => !Number.isNaN(id) && id > 0)

      const products =
        productIds.length > 0 ? await ProductTemplate.query().whereIn('id', productIds) : []
      const productMap = new Map(products.map((p) => [p.id, p]))

      for (const line of linesInput) {
        const productId = Number(line.product_id)
        const qty = Math.max(1, Number(line.qty) || 1)
        const product = productMap.get(productId)
        const productName =
          (line.product_name || '').trim() || (product ? product.name : `Ürün #${productId}`)
        const unitPrice = Math.max(
          0,
          Number(line.unit_price) || (product ? Number(product.price) : 0)
        )

        if (productId > 0 && qty > 0) {
          validLines.push({
            productId,
            productName,
            qty,
            unitPrice: roundMoney(unitPrice),
            subtotal: roundMoney(qty * unitPrice),
          })
        }
      }
    }

    if (validLines.length === 0) {
      session.flash('error', 'Lütfen siparişe en az bir geçerli ürün kalemi ekleyin.')
      return response.redirect().back()
    }

    const ref = await salesService.generateOrderReference()
    const linesTotal = roundMoney(validLines.reduce((sum, l) => sum + l.subtotal, 0))
    const amountTotalCurrency = linesTotal
    const totalAmount = currency.isBase ? linesTotal : roundMoney(linesTotal * currencyRate)

    let createdOrderId = 0
    await db.transaction(async (trx) => {
      const order = new SalesOrder()
      order.useTransaction(trx)
      order.ref = ref
      order.contactId = rawContactId
      order.orderDate = orderDate
      order.status = 'draft'
      order.currencyId = currency.id
      order.currencyRate = currencyRate
      order.amountTotalCurrency = amountTotalCurrency
      order.totalAmount = totalAmount
      order.notes = notes ? String(notes).trim() : null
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
      details: `${validLines.length} kalem ürün, Döviz: ${currency.code}, Toplam: ${currency.symbol}${amountTotalCurrency} (TRY: ₺${totalAmount})`,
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
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId)) {
      session.flash('error', 'Geçersiz sipariş ID numarası.')
      return response.redirect('/sales')
    }

    const [order, customers, rawProducts, stockMap, currencies, baseCurrency, auditLogs] =
      await Promise.all([
        SalesOrder.query()
          .where('id', orderId)
          .preload('customer')
          .preload('currency')
          .preload('lines')
          .first(),
        Contact.query().where('is_customer', true).orderBy('name', 'asc'),
        ProductTemplate.query()
          .where('status', 'active')
          .where('can_be_sold', true)
          .orderBy('name', 'asc'),
        stockService.getStockOnHandMap(),
        currencyService.getActiveCurrencies(),
        currencyService.getBaseCurrency(),
        audit.getForEntity('sales_order', orderId),
      ])

    if (!order) {
      session.flash('error', 'Sipariş bulunamadı.')
      return response.redirect('/sales')
    }

    interface LinkedInvoiceRecord {
      id: number
      ref: string
      payment_state: string
      total_amount: number
    }

    let linkedInvoices: LinkedInvoiceRecord[] = []
    try {
      const rawInvs = await db
        .from('invoices')
        .where('source_document', order.ref)
        .where('status', '!=', 'cancelled')
        .select('id', 'ref', 'payment_state', 'total_amount')
      linkedInvoices = rawInvs.map((inv) => ({
        id: inv.id,
        ref: inv.ref,
        payment_state: inv.payment_state,
        total_amount: Number(inv.total_amount) || 0,
      }))
    } catch {
      // Invoicing tablosu henüz yoksa veya hata verirse
    }

    const linkedInvoice = linkedInvoices.length > 0 ? linkedInvoices[0] : null

    // 🚚 Bağlı Stok Sevkiyatı (WH/OUT) Sorgusu
    let stockMovesCount = 0
    let stockStatus: 'waiting' | 'done' = 'waiting'
    try {
      const rawMoves = await db
        .from('stock_moves')
        .where('reference', `WH/OUT/${order.ref}`)
        .select('id', 'status', 'quantity')
      stockMovesCount = rawMoves.length
      if (stockMovesCount > 0) {
        stockStatus = rawMoves.every((m) => m.status === 'done') ? 'done' : 'waiting'
      }
    } catch {
      // Stock tablosu henüz yoksa
    }

    // 🏷️ Odoo Yaşam Döngüsü Durumu
    let lifecycleState: 'draft' | 'confirmed' | 'invoiced' | 'cancelled' = 'draft'
    if (order.status === 'cancelled') {
      lifecycleState = 'cancelled'
    } else if (order.status === 'confirmed' && linkedInvoice) {
      lifecycleState = 'invoiced'
    } else if (order.status === 'confirmed') {
      lifecycleState = 'confirmed'
    }

    const isConfirmed = order.status === 'confirmed'
    const isInvoiced = Boolean(linkedInvoice)

    const formattedOrder = {
      id: order.id,
      ref: order.ref,
      contactId: order.contactId,
      customer: order.customer ? order.customer.name : 'Bilinmeyen Müşteri',
      customerCompany: order.customer?.company || '',
      customerEmail: order.customer?.email || '',
      customerPhone: order.customer?.phone || '',
      customerAddress: order.customer?.address || '',
      date: order.orderDate,
      status: order.status,
      lifecycleState,
      currencyId: order.currencyId || baseCurrency.id,
      currencyCode: (order.currency || baseCurrency).code,
      currencySymbol: (order.currency || baseCurrency).symbol,
      currencyPosition: (order.currency || baseCurrency).position,
      currencyRate:
        Number(order.currencyRate) || Number((order.currency || baseCurrency).rate) || 1.0,
      amountTotalCurrency: Number(order.amountTotalCurrency) || Number(order.totalAmount) || 0,
      total: Number(order.totalAmount) || 0,
      notes: order.notes,
      lines: order.lines.map((line) => ({
        id: line.id,
        productId: line.productId,
        product: line.productName,
        qty: line.qty,
        qtyDelivered: isConfirmed ? line.qty : 0,
        qtyInvoiced: isInvoiced ? line.qty : 0,
        unitPrice: Number(line.unitPrice) || 0,
        subtotal: Number(line.subtotal) || 0,
      })),
    }

    const products = rawProducts.map((p) => ({
      id: p.id,
      name: p.name,
      price: Number(p.price) || 0,
      cost: Number(p.cost) || 0,
      internalRef: p.internalRef,
      type: p.type || 'storable',
      stock: p.type === 'service' ? null : stockMap.get(p.id) || 0,
    }))

    // 🎯 Odoo Smart Buttons Paketi
    const smartButtons = {
      deliveries: {
        count: isConfirmed ? (stockMovesCount > 0 ? stockMovesCount : 1) : 0,
        status: isConfirmed ? stockStatus : 'waiting',
        statusLabel: isConfirmed
          ? stockStatus === 'done'
            ? 'Tamamlandı'
            : 'Hazırlanıyor'
          : 'Bekliyor',
        url: `/stock/movements?search=${encodeURIComponent(order.ref)}`,
      },
      invoices: {
        count: linkedInvoices.length,
        status: linkedInvoice ? linkedInvoice.payment_state : 'none',
        statusLabel: linkedInvoice
          ? linkedInvoice.payment_state === 'paid'
            ? 'Ödendi'
            : 'Ödeme Bekliyor'
          : 'Fatura Yok',
        url: linkedInvoice ? `/invoicing/${linkedInvoice.id}` : '#',
        ref: linkedInvoice?.ref || null,
      },
      customer: {
        name: formattedOrder.customer,
        url: `/contacts/${order.contactId}`,
      },
    }

    return view.render('sales::form', {
      order: formattedOrder,
      invoice: linkedInvoice
        ? {
            id: linkedInvoice.id,
            ref: linkedInvoice.ref,
            paymentState: linkedInvoice.payment_state,
            totalAmount: linkedInvoice.total_amount,
          }
        : null,
      smartButtons,
      customers: customers.length ? customers : await Contact.query().orderBy('name', 'asc'),
      products: products.length ? products : await ProductTemplate.query().orderBy('name', 'asc'),
      currencies,
      baseCurrency,
      auditLogs,
    })
  }

  /**
   * ✅ Siparişi Onayla (Stok Yeterlilik Kontrolü + Depodan Çıkış + Audit Log)
   */
  async confirm({ params, response, session }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId)) {
      session.flash('error', 'Geçersiz sipariş ID.')
      return response.redirect('/sales')
    }

    const order = await SalesOrder.query().where('id', orderId).preload('lines').first()

    if (!order) {
      session.flash('error', 'Onaylanacak sipariş bulunamadı.')
      return response.redirect('/sales')
    }

    if (order.status === 'cancelled') {
      session.flash('error', 'İptal edilmiş bir sipariş tekrar onaylanamaz.')
      return response.redirect(`/sales/${order.id}`)
    }

    if (order.status === 'confirmed' || order.status === 'done') {
      session.flash('info', 'Bu sipariş zaten onaylanmış durumda.')
      return response.redirect(`/sales/${order.id}`)
    }

    // 🛑 1. Odoo Standart Stok Yeterlilik Kontrolü (Toplu Önbellekleme - N+1 Query Fix)
    const productIds = order.lines.map((l) => l.productId)
    const [products, stockMap] = await Promise.all([
      ProductTemplate.query().whereIn('id', productIds),
      stockService.getStockOnHandMap(),
    ])
    const productMap = new Map(products.map((p) => [p.id, p]))

    for (const line of order.lines) {
      const product = productMap.get(line.productId)
      if (product && product.type === 'storable') {
        const availableStock = stockMap.get(line.productId) || 0
        if (availableStock < line.qty) {
          session.flash(
            'error',
            `Yetersiz Stok! "${line.productName}" için depoda yalnızca ${availableStock} adet mevcut (Talep edilen: ${line.qty} adet). Lütfen önce Satın Alma / Mal Kabul işlemi yapın.`
          )
          return response.redirect(`/sales/${order.id}`)
        }
      }
    }

    order.status = 'confirmed'
    await order.save()

    // 📦 Satırların teslim edilen miktarlarını güncelle
    for (const line of order.lines) {
      line.qtyDelivered = line.qty
      line.invoiceStatus = 'to_invoice'
      await line.save()
    }

    // ⚡ 2. Addon'lar Arası Event Yayını (Stok Modülü Tarafından Yakalanır ve WH/OUT yapılır)
    await emitter.emit('sales:order_confirmed', {
      orderId: order.id,
      ref: order.ref,
      lines: order.lines.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        qty: l.qty,
      })),
    })

    // 📜 3. Çekirdek Loglama
    await audit.log({
      module: 'sales',
      action: 'Sipariş Onaylandı',
      summary: `${order.ref} numaralı sipariş onaylandı ve depodan stok çıkışı gerçekleştirildi.`,
      entityType: 'sales_order',
      entityId: order.id,
    })

    // 📧 4. Otomatik E-Posta Bildirimi Gönder
    try {
      const { default: mailService } = await import('../../base/services/mail_service.ts')
      const loadedOrder = await SalesOrder.query().where('id', order.id).preload('customer').first()
      if (loadedOrder) {
        const curr = loadedOrder.currency || (await currencyService.getBaseCurrency())
        await mailService.onSaleOrderConfirmed({
          id: loadedOrder.id,
          ref: loadedOrder.ref,
          orderDate: loadedOrder.orderDate,
          totalAmount: Number(loadedOrder.totalAmount) || 0,
          currencySymbol: curr.symbol,
          customer: loadedOrder.customer
            ? { name: loadedOrder.customer.name || undefined, email: loadedOrder.customer.email }
            : undefined,
        })
      }
    } catch {
      // sessizce devam et
    }

    session.flash('success', `"${order.ref}" siparişi onaylandı ve depodan sevkiyatı yapıldı!`)
    return response.redirect(`/sales/${order.id}`)
  }

  /**
   * 🧾 Odoo Standartlarında Fatura Oluştur (Invoicing Policy Enforced)
   */
  async createInvoice({ params, response, session }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId)) {
      session.flash('error', 'Geçersiz sipariş ID.')
      return response.redirect('/sales')
    }

    const order = await SalesOrder.query()
      .where('id', orderId)
      .preload('customer')
      .preload('currency')
      .preload('lines', (q) => q.preload('product'))
      .first()

    if (!order) {
      session.flash('error', 'Sipariş bulunamadı.')
      return response.redirect('/sales')
    }

    if (order.status !== 'confirmed' && order.status !== 'done') {
      session.flash('error', 'Yalnızca onaylanmış siparişler faturalandırılabilir.')
      return response.redirect(`/sales/${order.id}`)
    }

    // 🛑 Odoo Invoicing Policy: Teslim edilmiş ve henüz faturalanmamış miktarları kontrol et
    const defaultTaxRate = SYSTEM_DEFAULTS.defaultVatRate * 100
    const invoiceableLines: Array<{
      line: SalesOrderLine
      qtyToInvoice: number
      subtotal: number
      taxRate: number
      taxAmount: number
    }> = []

    for (const line of order.lines) {
      const delivered = Number(line.qtyDelivered) || 0
      const invoiced = Number(line.qtyInvoiced) || 0
      const qtyToInvoice = Math.max(0, delivered - invoiced)

      if (qtyToInvoice > 0) {
        const lineSubtotal = roundMoney(qtyToInvoice * Number(line.unitPrice))
        const lineTaxRate =
          line.taxRate !== null && line.taxRate !== undefined && Number(line.taxRate) >= 0
            ? Number(line.taxRate)
            : defaultTaxRate
        const lineTaxAmount = roundMoney(lineSubtotal * (lineTaxRate / 100))
        invoiceableLines.push({
          line,
          qtyToInvoice,
          subtotal: lineSubtotal,
          taxRate: lineTaxRate,
          taxAmount: lineTaxAmount,
        })
      }
    }

    if (invoiceableLines.length === 0) {
      session.flash(
        'error',
        'Bu siparişte faturalandırılacak teslim edilmiş ürün bulunmamaktadır (Tüm kalemler faturalanmış veya henüz teslim edilmemiş).'
      )
      return response.redirect(`/sales/${order.id}`)
    }

    // Fatura Oluşturma
    const { default: Invoice } = await import('../../invoicing/models/invoice.ts')
    const { default: InvoiceLine } = await import('../../invoicing/models/invoice_line.ts')
    const { default: invoicingService } =
      await import('../../invoicing/services/invoicing_service.ts')

    const invRef = await invoicingService.generateInvoiceReference('out_invoice')
    const untaxedAmount = roundMoney(invoiceableLines.reduce((sum, item) => sum + item.subtotal, 0))
    const taxAmount = roundMoney(invoiceableLines.reduce((sum, item) => sum + item.taxAmount, 0))
    const totalAmount = roundMoney(untaxedAmount + taxAmount)

    let createdInvoiceId = 0
    await db.transaction(async (trx) => {
      const invoice = new Invoice()
      invoice.useTransaction(trx)
      invoice.ref = invRef
      invoice.type = 'out_invoice'
      invoice.profileId = 'TICARIFATURA'
      invoice.invoiceTypeCode = 'SATIS'
      invoice.contactId = order.contactId ?? order.partnerId ?? 0
      invoice.invoiceDate = new Date().toISOString().split('T')[0]
      invoice.status = 'draft'
      invoice.paymentState = 'not_paid'
      invoice.sourceDocument = order.ref
      invoice.untaxedAmount = untaxedAmount
      invoice.taxAmount = taxAmount
      invoice.totalAmount = totalAmount
      invoice.currencyId = order.currencyId
      invoice.currencyRate = order.currencyRate
      invoice.amountTotalCurrency = totalAmount
      invoice.notes = `[${order.ref}] numaralı satış siparişine istinaden oluşturulmuştur.`
      await invoice.save()

      createdInvoiceId = invoice.id

      for (const item of invoiceableLines) {
        const invLine = new InvoiceLine()
        invLine.useTransaction(trx)
        invLine.invoiceId = invoice.id
        invLine.productId = item.line.productId
        invLine.productName = item.line.productName
        invLine.qty = item.qtyToInvoice
        invLine.unitPrice = Number(item.line.unitPrice)
        invLine.taxRate = item.taxRate
        invLine.taxAmount = item.taxAmount
        invLine.subtotal = item.subtotal
        await invLine.save()

        // Satış satırındaki faturalanan miktarı güncelle
        item.line.useTransaction(trx)
        item.line.qtyInvoiced = Number(item.line.qtyInvoiced || 0) + item.qtyToInvoice
        if (item.line.qtyInvoiced >= item.line.qty) {
          item.line.invoiceStatus = 'invoiced'
        }
        await item.line.save()
      }
    })

    await audit.log({
      module: 'sales',
      action: 'Satış Faturası Oluşturuldu',
      summary: `[${order.ref}] için [${invRef}] faturası kesildi (Tutar: ₺${totalAmount}).`,
      entityType: 'sales_order',
      entityId: order.id,
    })

    session.flash('success', `[${invRef}] numaralı satış faturası başarıyla oluşturuldu!`)
    return response.redirect(`/invoicing/invoices/${createdInvoiceId}`)
  }

  /**
   * ❌ Siparişi İptal Et + Audit Log
   */
  async cancel({ params, response, session }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId)) {
      session.flash('error', 'Geçersiz sipariş ID.')
      return response.redirect('/sales')
    }

    const order = await SalesOrder.find(orderId)

    if (!order) {
      session.flash('error', 'İptal edilecek sipariş bulunamadı.')
      return response.redirect('/sales')
    }

    if (order.status === 'cancelled' || order.state === 'cancelled') {
      session.flash('info', 'Bu sipariş zaten iptal edilmiş.')
      return response.redirect(`/sales/${order.id}`)
    }

    const currentState = order.state || order.status || 'draft'
    if (!SalesOrderStateMachine.canTransition(currentState, 'cancelled')) {
      session.flash('error', `"${currentState}" durumundaki bir sipariş iptal edilemez.`)
      return response.redirect(`/sales/${order.id}`)
    }

    if (order.companyId && order.partnerId) {
      await salesOrderService.cancelOrder(order.id, { companyId: order.companyId })
    } else {
      order.status = 'cancelled'
      order.state = 'cancelled'
      await order.save()
    }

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

  /**
   * 🖨️ Resmi Satış Siparişi & Teklif Formu A4 Yazdırma / PDF
   */
  async print({ view, params, response, session }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId)) {
      session.flash('error', 'Geçersiz sipariş ID.')
      return response.redirect('/sales')
    }

    const order = await SalesOrder.query()
      .where('id', orderId)
      .preload('customer')
      .preload('lines')
      .first()

    if (!order) {
      session.flash('error', 'Sipariş bulunamadı.')
      return response.redirect('/sales')
    }

    const formattedOrder = {
      id: order.id,
      ref: order.ref,
      customer: order.customer ? order.customer.name : 'Bilinmeyen Müşteri',
      customerCompany: order.customer?.company || '',
      customerAddress: order.customer
        ? `${order.customer.address || ''} ${order.customer.city || ''}`.trim()
        : '',
      customerTaxId: order.customer?.taxId || '',
      date: order.orderDate,
      status: order.status,
      statusMeta: getSalesOrderStatusMeta(order.status),
      total: Number(order.totalAmount) || 0,
      notes: order.notes,
      lines: order.lines.map((line) => ({
        id: line.id,
        product: line.productName,
        qty: line.qty,
        unitPrice: Number(line.unitPrice) || 0,
        subtotal: Number(line.subtotal) || 0,
      })),
    }

    return view.render('sales::print', { order: formattedOrder })
  }
}
