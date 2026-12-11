import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import emitter from '@adonisjs/core/services/emitter'
import '../../../app/events.ts'
import PurchaseOrder from '../models/purchase_order.ts'
import PurchaseOrderLine from '../models/purchase_order_line.ts'
import Contact from '../../contacts/models/contact.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import purchaseService, { type ValidatedPurchaseLine } from '../services/purchase_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import Currency from '../../base/models/currency.ts'
import currencyService from '../../base/services/currency_service.ts'
import { isPurchaseOrderStatus, getPurchaseOrderStatusMeta } from '../constants.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'

export default class PurchaseController {
  /**
   * 📋 Satın Alma Siparişleri Listesi & Odoo Tarzı Durum Sekmeleri
   */
  async index({ view, request, response }: HttpContext) {
    const searchQuery = request.input('q', '').trim()
    const statusParam = request.input('status', 'all')
    const statusFilter = isPurchaseOrderStatus(statusParam) ? statusParam : 'all'

    let query = PurchaseOrder.query()
      .preload('supplier')
      .preload('currency')
      .preload('lines')
      .orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder.whereILike('ref', `%${searchQuery}%`).orWhereHas('supplier', (sQuery) => {
          sQuery.whereILike('name', `%${searchQuery}%`).orWhereILike('company', `%${searchQuery}%`)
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
        'satin_alma_siparisleri',
        [
          { header: 'Referans', value: (o) => o.ref },
          {
            header: 'Tedarikçi',
            value: (o) =>
              o.supplier
                ? o.supplier.company
                  ? `${o.supplier.name} (${o.supplier.company})`
                  : o.supplier.name
                : 'Bilinmeyen Tedarikçi',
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
      purchaseService.calculateStats(),
      currencyService.getBaseCurrency(),
    ])

    const orders = paginatedOrders.data.map((order) => {
      const curr = order.currency || baseCurrency
      return {
        id: order.id,
        ref: order.ref,
        supplier: order.supplier
          ? order.supplier.company
            ? `${order.supplier.name} (${order.supplier.company})`
            : order.supplier.name
          : 'Bilinmeyen Tedarikçi',
        date: order.orderDate,
        total: Number(order.totalAmount) || 0,
        totalCurrency: Number(order.amountTotalCurrency) || Number(order.totalAmount) || 0,
        currencyCode: curr.code,
        currencySymbol: curr.symbol,
        currencyPosition: curr.position,
        currencyRate: Number(order.currencyRate) || Number(curr.rate) || 1.0,
        status: order.status,
        statusMeta: getPurchaseOrderStatusMeta(order.status),
        itemCount: order.lines
          ? order.lines.reduce((sum: number, l) => sum + (Number(l.qty) || 0), 0)
          : 0,
      }
    })

    return view.render('purchase::list', {
      orders,
      pagination: paginatedOrders.meta,
      stats,
      searchQuery,
      statusFilter,
    })
  }

  /**
   * ➕ Yeni Satın Alma Siparişi Formu (Yalnızca Tedarikçileri ve Satın Alınabilir Ürünleri Listeler)
   */
  async create({ view }: HttpContext) {
    let [suppliers, products, currencies, baseCurrency] = await Promise.all([
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
      ProductTemplate.query()
        .where('status', 'active')
        .where('can_be_purchased', true)
        .orderBy('name', 'asc'),
      currencyService.getActiveCurrencies(),
      currencyService.getBaseCurrency(),
    ])

    if (suppliers.length === 0) {
      suppliers = await Contact.query().orderBy('name', 'asc')
    }

    if (products.length === 0) {
      products = await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc')
    }

    return view.render('purchase::form', {
      order: null,
      suppliers,
      products,
      currencies,
      baseCurrency,
      auditLogs: [],
    })
  }

  /**
   * 💾 Yeni Satın Alma Siparişi Kaydet + Audit Log
   */
  async store({ request, response, session }: HttpContext) {
    const rawSupplierId = Number(request.input('supplier_id'))
    const orderDate = request.input('order_date') || new Date().toISOString().split('T')[0]
    const notes = request.input('notes')
    const linesInput = request.input('lines', [])
    const currencyId = Number(request.input('currency_id')) || null
    let currencyRate = Math.max(0.0001, Number(request.input('currency_rate')) || 1.0)

    if (!rawSupplierId || Number.isNaN(rawSupplierId)) {
      session.flash('error', 'Lütfen sipariş için geçerli bir tedarikçi seçin.')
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

    const validLines: ValidatedPurchaseLine[] = []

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
          Number(line.unit_price) || (product ? Number(product.cost) : 0)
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
      session.flash('error', 'Lütfen satın alma siparişine en az bir geçerli ürün kalemi ekleyin.')
      return response.redirect().back()
    }

    const ref = await purchaseService.generateOrderReference()
    const linesTotal = roundMoney(validLines.reduce((sum, l) => sum + l.subtotal, 0))
    const amountTotalCurrency = linesTotal
    const totalAmount = currency.isBase ? linesTotal : roundMoney(linesTotal * currencyRate)

    let createdOrderId = 0
    await db.transaction(async (trx) => {
      const order = new PurchaseOrder()
      order.useTransaction(trx)
      order.ref = ref
      order.supplierId = rawSupplierId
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
        const orderLine = new PurchaseOrderLine()
        orderLine.useTransaction(trx)
        orderLine.purchaseOrderId = order.id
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
      module: 'purchase',
      action: 'Satın Alma Oluşturuldu',
      summary: `${ref} numaralı satın alma siparişi oluşturuldu.`,
      details: `${validLines.length} kalem hammadde/ürün, Döviz: ${currency.code}, Toplam: ${currency.symbol}${amountTotalCurrency} (TRY: ₺${totalAmount})`,
      entityType: 'purchase_order',
      entityId: createdOrderId,
    })

    session.flash('success', `"${ref}" referanslı satın alma siparişi taslak olarak kaydedildi.`)
    return response.redirect(`/purchase/${createdOrderId}`)
  }

  /**
   * 🔍 Sipariş Detayı, Görüntüleme ve Aktivite Zaman Tüneli
   */
  async show({ view, params, response, session }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId)) {
      session.flash('error', 'Geçersiz satın alma siparişi ID numarası.')
      return response.redirect('/purchase')
    }

    const [order, suppliers, products, currencies, baseCurrency, auditLogs] = await Promise.all([
      PurchaseOrder.query()
        .where('id', orderId)
        .preload('supplier')
        .preload('currency')
        .preload('lines')
        .first(),
      Contact.query().where('is_supplier', true).orderBy('name', 'asc'),
      ProductTemplate.query()
        .where('status', 'active')
        .where('can_be_purchased', true)
        .orderBy('name', 'asc'),
      currencyService.getActiveCurrencies(),
      currencyService.getBaseCurrency(),
      audit.getForEntity('purchase_order', orderId),
    ])

    if (!order) {
      session.flash('error', 'Satın alma siparişi bulunamadı.')
      return response.redirect('/purchase')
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

    // 📦 Bağlı Mal Kabul (WH/IN) Sorgusu
    let stockMovesCount = 0
    let stockStatus: 'waiting' | 'done' = 'waiting'
    try {
      const rawMoves = await db
        .from('stock_moves')
        .where('reference', `WH/IN/${order.ref}`)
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
    const isBilled = Boolean(linkedInvoice)

    const formattedOrder = {
      id: order.id,
      ref: order.ref,
      supplierId: order.supplierId,
      supplier: order.supplier ? order.supplier.name : 'Bilinmeyen Tedarikçi',
      supplierCompany: order.supplier?.company || '',
      supplierEmail: order.supplier?.email || '',
      supplierPhone: order.supplier?.phone || '',
      supplierAddress: order.supplier?.address || '',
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
        qtyReceived: isConfirmed ? line.qty : 0,
        qtyBilled: isBilled ? line.qty : 0,
        unitPrice: Number(line.unitPrice) || 0,
        subtotal: Number(line.subtotal) || 0,
      })),
    }

    // 🎯 Odoo Smart Buttons Paketi
    const smartButtons = {
      receipts: {
        count: isConfirmed ? (stockMovesCount > 0 ? stockMovesCount : 1) : 0,
        status: isConfirmed ? stockStatus : 'waiting',
        statusLabel: isConfirmed
          ? stockStatus === 'done'
            ? 'Depoya Alındı'
            : 'Mal Kabul Bekliyor'
          : 'Bekliyor',
        url: `/stock/movements?search=${encodeURIComponent(order.ref)}`,
      },
      bills: {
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
      supplier: {
        name: formattedOrder.supplier,
        url: `/contacts/${order.supplierId}`,
      },
    }

    return view.render('purchase::form', {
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
      suppliers: suppliers.length ? suppliers : await Contact.query().orderBy('name', 'asc'),
      products: products.length ? products : await ProductTemplate.query().orderBy('name', 'asc'),
      currencies,
      baseCurrency,
      auditLogs,
    })
  }

  /**
   * ✅ Satın Alma Siparişini Onayla (Event Tetikleyerek Depoya Stok Girişi Yapar 📈 + Audit Log)
   */
  async confirm({ params, response, session }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId)) {
      session.flash('error', 'Geçersiz sipariş ID.')
      return response.redirect('/purchase')
    }

    const order = await PurchaseOrder.query().where('id', orderId).preload('lines').first()

    if (!order) {
      session.flash('error', 'Onaylanacak sipariş bulunamadı.')
      return response.redirect('/purchase')
    }

    if (order.status === 'cancelled') {
      session.flash('error', 'İptal edilmiş bir sipariş tekrar onaylanamaz.')
      return response.redirect(`/purchase/${order.id}`)
    }

    if (order.status === 'confirmed') {
      session.flash('info', 'Bu sipariş zaten onaylanmış durumda.')
      return response.redirect(`/purchase/${order.id}`)
    }

    // 🛡️ Odoo Satınalma Onay Matrisi: 50.000 TL üzeri siparişler yönetici onayına düşer
    const APPROVAL_LIMIT = 50000
    const isOverLimit = Number(order.totalAmount) >= APPROVAL_LIMIT

    if (order.status === 'draft' && isOverLimit) {
      order.status = 'to_approve'
      await order.save()

      await audit.log({
        module: 'purchase',
        action: 'Yönetici Onayına Sunuldu',
        summary: `${order.ref} siparişi ₺${order.totalAmount} tutarı sebebiyle onay limitini aştı ve Yönetici Onayına gönderildi.`,
        entityType: 'purchase_order',
        entityId: order.id,
      })

      session.flash(
        'warning',
        `"${order.ref}" sipariş tutarı (₺${Number(order.totalAmount).toLocaleString('tr-TR')}) 50.000 TL onay limitini aştığı için "Yönetici Onayı Bekliyor" durumuna alındı. Lütfen bir yönetici onaylasın.`
      )
      return response.redirect(`/purchase/${order.id}`)
    }

    order.status = 'confirmed'
    await order.save()

    // ⚡ Addon'lar Arası Event Yayını (Stok Modülü Tarafından Yakalanır ve Mal Kabul WH/IN yapılır)
    await emitter.emit('purchase:order_confirmed', {
      orderId: order.id,
      ref: order.ref,
      lines: order.lines.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        qty: l.qty,
      })),
    })

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'purchase',
      action: 'Satın Alma Onaylandı',
      summary: `${order.ref} siparişi onaylandı ve depoya mal kabul girişi gerçekleştirildi.`,
      entityType: 'purchase_order',
      entityId: order.id,
    })

    session.flash('success', `"${order.ref}" siparişi onaylandı ve ürünler depoya kabul edildi!`)
    return response.redirect(`/purchase/${order.id}`)
  }

  /**
   * ❌ Siparişi İptal Et + Audit Log
   */
  async cancel({ params, response, session }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId)) {
      session.flash('error', 'Geçersiz sipariş ID.')
      return response.redirect('/purchase')
    }

    const order = await PurchaseOrder.find(orderId)

    if (!order) {
      session.flash('error', 'İptal edilecek sipariş bulunamadı.')
      return response.redirect('/purchase')
    }

    if (order.status === 'cancelled') {
      session.flash('info', 'Bu sipariş zaten iptal edilmiş.')
      return response.redirect(`/purchase/${order.id}`)
    }

    order.status = 'cancelled'
    await order.save()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'purchase',
      action: 'Satın Alma İptal Edildi',
      summary: `${order.ref} numaralı satın alma siparişi iptal edildi.`,
      entityType: 'purchase_order',
      entityId: order.id,
    })

    session.flash('warning', `"${order.ref}" numaralı sipariş iptal edildi.`)
    return response.redirect(`/purchase/${order.id}`)
  }

  /**
   * ⚙️ Modül Ayarları (Kalıcı PurchaseSetting deposu — 4 Sekmeli SAP/Dynamics Ayar Merkezi)
   */
  async settings({ view, request }: HttpContext) {
    const { default: purchaseEnterpriseService } =
      await import('../services/purchase_enterprise_service.ts')
    const config = await purchaseEnterpriseService.getSettings()
    const currentTab = request.input('tab', 'orders')
    return view.render('purchase::settings', { config, currentTab })
  }

  /**
   * 💾 Modül Ayarlarını Kalıcı Olarak Kaydet + Audit Log
   */
  async updateSettings({ request, response, session }: HttpContext) {
    const { default: purchaseEnterpriseService } =
      await import('../services/purchase_enterprise_service.ts')
    const tab = request.input('tab') || 'orders'
    const boolVal = (k: string) => request.input(k) === 'on' || request.input(k) === '1'

    if (tab === 'orders') {
      await purchaseEnterpriseService.saveSettings({
        orderPrefix: String(request.input('order_prefix') || 'PO').toUpperCase(),
        prPrefix: String(request.input('pr_prefix') || 'PR').toUpperCase(),
        rfqPrefix: String(request.input('rfq_prefix') || 'RFQ').toUpperCase(),
        agreementPrefix: String(request.input('agreement_prefix') || 'AGR').toUpperCase(),
        defaultPaymentTerm: String(request.input('default_payment_term') || '30_days'),
        defaultIncoterms: String(request.input('default_incoterms') || 'DAP').toUpperCase(),
      })
    } else if (tab === 'approvals') {
      await purchaseEnterpriseService.saveSettings({
        approvalLimit: Number(request.input('approval_limit') || 50000),
      })
    } else if (tab === 'matching') {
      await purchaseEnterpriseService.saveSettings({
        autoReceipt: boolVal('auto_receipt'),
        threeWayMatching: boolVal('three_way_matching'),
        matchingTolerancePercent: Number(request.input('matching_tolerance_percent') || 2),
      })
    }

    await audit.log({
      module: 'purchase',
      action: 'Ayar Değişikliği',
      summary: `Satın Alma parametreleri güncellendi (${tab}).`,
      entityType: 'settings',
      details: JSON.stringify(request.all()),
    })

    session.flash('success', 'Satın Alma parametreleri kalıcı olarak kaydedildi.')
    return response.redirect(`/purchase/settings?tab=${tab}`)
  }

  /**
   * 🖨️ Resmi Satın Alma Siparişi Formu A4 Yazdırma / PDF
   */
  async print({ view, params, response, session }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId)) {
      session.flash('error', 'Geçersiz sipariş ID.')
      return response.redirect('/purchase')
    }

    const order = await PurchaseOrder.query()
      .where('id', orderId)
      .preload('supplier')
      .preload('lines')
      .first()

    if (!order) {
      session.flash('error', 'Satın alma siparişi bulunamadı.')
      return response.redirect('/purchase')
    }

    const formattedOrder = {
      id: order.id,
      ref: order.ref,
      supplier: order.supplier ? order.supplier.name : 'Bilinmeyen Tedarikçi',
      supplierCompany: order.supplier?.company || '',
      supplierAddress: order.supplier
        ? `${order.supplier.address || ''} ${order.supplier.city || ''}`.trim()
        : '',
      supplierTaxId: order.supplier?.taxId || '',
      date: order.orderDate,
      status: order.status,
      statusMeta: getPurchaseOrderStatusMeta(order.status),
      total: Number(order.totalAmount) || 0,
      notes: order.notes,
      lines: order.lines.map((line) => ({
        id: line.id,
        productName: line.productName,
        qty: line.qty,
        unitPrice: Number(line.unitPrice) || 0,
        subtotal: Number(line.subtotal) || 0,
      })),
    }

    return view.render('purchase::print', { order: formattedOrder })
  }
}
