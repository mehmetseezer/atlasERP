import type { HttpContext } from '@adonisjs/core/http'
import Invoice from '../models/invoice.ts'
import Contact from '../../contacts/models/contact.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import invoicingService from '../services/invoicing_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import db from '@adonisjs/lucid/services/db'
import InvoiceLine from '../models/invoice_line.ts'
import { roundMoney, calcVat } from '../../../app/utils/money.ts'
import {
  type InvoiceType,
  isInvoiceType,
  isPaymentMethod,
} from '../constants.ts'

export default class InvoiceController {
  /**
   * 📊 Finansal Genel Bakış Panosu
   */
  async overview({ view }: HttpContext) {
    const [stats, recentInvoices, recentPayments] = await Promise.all([
      invoicingService.calculateStats(),
      Invoice.query().preload('contact').orderBy('id', 'desc').limit(8),
      db.from('invoice_payments')
        .join('invoices', 'invoice_payments.invoice_id', 'invoices.id')
        .join('contacts', 'invoices.contact_id', 'contacts.id')
        .select(
          'invoice_payments.*',
          'invoices.ref as invoice_ref',
          'invoices.type as invoice_type',
          'contacts.name as contact_name'
        )
        .orderBy('invoice_payments.id', 'desc')
        .limit(6),
    ])

    const formattedInvoices = recentInvoices.map((inv) => ({
      id: inv.id,
      ref: inv.ref,
      type: inv.type,
      contact: inv.contact ? inv.contact.name : '—',
      date: inv.invoiceDate,
      total: Number(inv.totalAmount) || 0,
      status: inv.status,
      paymentState: inv.paymentState,
      residual: Number(inv.amountResidual) || 0,
    }))

    return view.render('invoicing::overview', {
      stats,
      recentInvoices: formattedInvoices,
      recentPayments,
    })
  }

  /**
   * 📄 Müşteri Faturaları Listesi (out_invoice) & Odoo Sekmeleri
   */
  async invoices({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const statusFilter = request.input('status', 'all') // all | not_paid | paid | draft | cancelled

    let query = Invoice.query().where('type', 'out_invoice').preload('contact').preload('lines').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('ref', `%${searchQuery}%`)
          .orWhereILike('source_document', `%${searchQuery}%`)
          .orWhereHas('contact', (cQuery) => {
            cQuery.whereILike('name', `%${searchQuery}%`).orWhereILike('company', `%${searchQuery}%`)
          })
      })
    }

    if (statusFilter === 'draft') {
      query = query.where('status', 'draft')
    } else if (statusFilter === 'not_paid') {
      query = query.where('status', 'posted').where('payment_state', '!=', 'paid')
    } else if (statusFilter === 'paid') {
      query = query.where('payment_state', 'paid')
    } else if (statusFilter === 'cancelled') {
      query = query.where('status', 'cancelled')
    }

    const rawInvoices = await query

    const invoices = rawInvoices.map((inv) => ({
      id: inv.id,
      ref: inv.ref,
      type: inv.type,
      contact: inv.contact ? (inv.contact.company ? `${inv.contact.name} (${inv.contact.company})` : inv.contact.name) : '—',
      date: inv.invoiceDate,
      dueDate: inv.dueDate || '—',
      sourceDocument: inv.sourceDocument || '—',
      total: Number(inv.totalAmount) || 0,
      paid: Number(inv.amountPaid) || 0,
      residual: Number(inv.amountResidual) || 0,
      status: inv.status,
      paymentState: inv.paymentState,
    }))

    return view.render('invoicing::list', {
      title: 'Müşteri Faturaları',
      subtitle: 'Müşterilere kesilen satış faturaları ve tahsilat durumları',
      invoices,
      type: 'out_invoice',
      searchQuery,
      statusFilter,
    })
  }

  /**
   * 📄 Tedarikçi Faturaları Listesi (in_invoice) & Odoo Sekmeleri
   */
  async bills({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const statusFilter = request.input('status', 'all')

    let query = Invoice.query().where('type', 'in_invoice').preload('contact').preload('lines').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('ref', `%${searchQuery}%`)
          .orWhereILike('source_document', `%${searchQuery}%`)
          .orWhereHas('contact', (cQuery) => {
            cQuery.whereILike('name', `%${searchQuery}%`).orWhereILike('company', `%${searchQuery}%`)
          })
      })
    }

    if (statusFilter === 'draft') {
      query = query.where('status', 'draft')
    } else if (statusFilter === 'not_paid') {
      query = query.where('status', 'posted').where('payment_state', '!=', 'paid')
    } else if (statusFilter === 'paid') {
      query = query.where('payment_state', 'paid')
    } else if (statusFilter === 'cancelled') {
      query = query.where('status', 'cancelled')
    }

    const rawInvoices = await query

    const invoices = rawInvoices.map((inv) => ({
      id: inv.id,
      ref: inv.ref,
      type: inv.type,
      contact: inv.contact ? (inv.contact.company ? `${inv.contact.name} (${inv.contact.company})` : inv.contact.name) : '—',
      date: inv.invoiceDate,
      dueDate: inv.dueDate || '—',
      sourceDocument: inv.sourceDocument || '—',
      total: Number(inv.totalAmount) || 0,
      paid: Number(inv.amountPaid) || 0,
      residual: Number(inv.amountResidual) || 0,
      status: inv.status,
      paymentState: inv.paymentState,
    }))

    return view.render('invoicing::list', {
      title: 'Tedarikçi Faturaları',
      subtitle: 'Tedarikçilerden gelen mal ve hizmet alım faturaları ve ödeme durumları',
      invoices,
      type: 'in_invoice',
      searchQuery,
      statusFilter,
    })
  }

  /**
   * ➕ Yeni Serbest Fatura Formu
   */
  async create({ view, request }: HttpContext) {
    const type = request.input('type', 'out_invoice') as 'out_invoice' | 'in_invoice'
    const isCustomer = type === 'out_invoice'

    const [contacts, products] = await Promise.all([
      Contact.query()
        .where(isCustomer ? 'is_customer' : 'is_supplier', true)
        .orderBy('name', 'asc'),
      ProductTemplate.query()
        .where('status', 'active')
        .where(isCustomer ? 'can_be_sold' : 'can_be_purchased', true)
        .orderBy('name', 'asc'),
    ])

    return view.render('invoicing::form', {
      invoice: null,
      type,
      contacts: contacts.length ? contacts : await Contact.query().orderBy('name', 'asc'),
      products: products.length ? products : await ProductTemplate.query().where('status', 'active').orderBy('name', 'asc'),
      payments: [],
      auditLogs: [],
    })
  }

  /**
   * 💾 Yeni Fatura Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const rawType = request.input('type')
    const type: InvoiceType = isInvoiceType(rawType) ? rawType : 'out_invoice'
    const contactId = Number(request.input('contact_id'))
    const invoiceDate = request.input('invoice_date') || new Date().toISOString().split('T')[0]
    const dueDate = request.input('due_date') || invoiceDate
    const notes = (request.input('notes') || '').trim()
    const linesInput = request.input('lines', [])

    if (!contactId) {
      session.flash('error', 'Lütfen bir cari (Müşteri/Tedarikçi) seçin.')
      return response.redirect().back()
    }

    interface ValidInvoiceLine {
      productId: number
      productName: string
      qty: number
      unitPrice: number
      taxRate: number
      taxAmount: number
      subtotal: number
    }

    const validLines: ValidInvoiceLine[] = []
    let untaxedTotal = 0
    let taxTotal = 0

    if (Array.isArray(linesInput) && linesInput.length > 0) {
      const productIds = linesInput.map((l) => Number(l.product_id)).filter((id) => id > 0)
      const products = productIds.length > 0 ? await ProductTemplate.query().whereIn('id', productIds) : []
      const productMap = new Map(products.map((p) => [p.id, p]))

      for (const line of linesInput) {
        const productId = Number(line.product_id)
        const qty = Number(line.qty) || 1
        const unitPrice = roundMoney(Number(line.unit_price) || 0)
        const taxRate = Number(line.tax_rate) || 20

        if (productId > 0 && qty > 0) {
          const product = productMap.get(productId)
          const lineUntaxed = roundMoney(qty * unitPrice)
          const { vat: lineTax, total: lineSubtotal } = calcVat(lineUntaxed, taxRate)

          untaxedTotal = roundMoney(untaxedTotal + lineUntaxed)
          taxTotal = roundMoney(taxTotal + lineTax)

          validLines.push({
            productId,
            productName: product ? product.name : `Ürün #${productId}`,
            qty,
            unitPrice,
            taxRate,
            taxAmount: lineTax,
            subtotal: lineSubtotal,
          })
        }
      }
    }

    if (validLines.length === 0) {
      session.flash('error', 'Lütfen faturaya en az bir ürün kalemi ekleyin.')
      return response.redirect().back()
    }

    const ref = await invoicingService.generateInvoiceReference(type)
    const totalAmount = roundMoney(untaxedTotal + taxTotal)

    let createdInvoiceId = 0
    await db.transaction(async (trx) => {
      const invoice = new Invoice()
      invoice.useTransaction(trx)
      invoice.ref = ref
      invoice.type = type
      invoice.contactId = contactId
      invoice.invoiceDate = invoiceDate
      invoice.dueDate = dueDate
      invoice.status = 'posted'
      invoice.paymentState = 'not_paid'
      invoice.untaxedAmount = untaxedTotal
      invoice.taxAmount = taxTotal
      invoice.totalAmount = totalAmount
      invoice.amountPaid = 0
      invoice.amountResidual = totalAmount
      invoice.notes = notes || null
      await invoice.save()

      createdInvoiceId = invoice.id

      for (const vl of validLines) {
        const invLine = new InvoiceLine()
        invLine.useTransaction(trx)
        invLine.invoiceId = invoice.id
        invLine.productId = vl.productId
        invLine.productName = vl.productName
        invLine.qty = vl.qty
        invLine.unitPrice = vl.unitPrice
        invLine.taxRate = vl.taxRate
        invLine.taxAmount = vl.taxAmount
        invLine.subtotal = vl.subtotal
        await invLine.save()
      }
    })

    // ⚡ Genel Muhasebe Çift Taraflı Yevmiye Kaydı
    try {
      const generalLedgerService = (await import('../services/general_ledger_service.ts')).default
      await generalLedgerService.createJournalFromInvoice(createdInvoiceId)
    } catch {
      // sessizce devam et
    }

    const typeLabel = type === 'out_invoice' ? 'Müşteri Faturası' : 'Tedarikçi Faturası'
    await audit.log({
      module: 'invoicing',
      action: `${typeLabel} Kesildi`,
      summary: `"${ref}" referanslı ${typeLabel.toLowerCase()} oluşturuldu.`,
      details: `Toplam: ₺${totalAmount.toLocaleString('tr-TR')} (KDV: ₺${taxTotal.toLocaleString('tr-TR')})`,
      entityType: 'invoice',
      entityId: createdInvoiceId,
    })

    session.flash('success', `"${ref}" faturası başarıyla oluşturuldu.`)
    return response.redirect(`/invoicing/${createdInvoiceId}`)
  }

  /**
   * 🔍 Fatura Detayı ve Ödeme Zaman Tüneli
   */
  async show({ view, params, response, session }: HttpContext) {
    const [invoice, auditLogs] = await Promise.all([
      Invoice.query()
        .where('id', params.id)
        .preload('contact')
        .preload('lines')
        .preload('payments', (pQuery) => pQuery.orderBy('id', 'desc'))
        .first(),
      audit.getForEntity('invoice', Number(params.id)),
    ])

    if (!invoice) {
      session.flash('error', 'Fatura bulunamadı.')
      return response.redirect('/invoicing')
    }

    const formattedInvoice = {
      id: invoice.id,
      ref: invoice.ref,
      type: invoice.type,
      contactId: invoice.contactId,
      contactName: invoice.contact ? invoice.contact.name : 'Bilinmeyen Cari',
      contactCompany: invoice.contact?.company || '',
      contactAddress: invoice.contact ? `${invoice.contact.address || ''} ${invoice.contact.city || ''}`.trim() : '',
      contactTaxId: invoice.contact?.taxId || '—',
      date: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      status: invoice.status,
      paymentState: invoice.paymentState,
      sourceDocument: invoice.sourceDocument,
      untaxedAmount: Number(invoice.untaxedAmount) || 0,
      taxAmount: Number(invoice.taxAmount) || 0,
      totalAmount: Number(invoice.totalAmount) || 0,
      amountPaid: Number(invoice.amountPaid) || 0,
      amountResidual: Number(invoice.amountResidual) || 0,
      notes: invoice.notes,
      lines: invoice.lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        productName: l.productName,
        qty: l.qty,
        unitPrice: Number(l.unitPrice) || 0,
        taxRate: l.taxRate,
        taxAmount: Number(l.taxAmount) || 0,
        subtotal: Number(l.subtotal) || 0,
      })),
      payments: invoice.payments.map((p) => ({
        id: p.id,
        amount: Number(p.amount) || 0,
        date: p.paymentDate,
        method: p.paymentMethod,
        reference: p.reference,
        notes: p.notes,
      })),
    }

    return view.render('invoicing::form', {
      invoice: formattedInvoice,
      type: invoice.type,
      auditLogs,
    })
  }

  /**
   * 💳 Faturaya Ödeme / Tahsilat Kaydet
   */
  async pay({ params, request, response, session }: HttpContext) {
    const amount = Number(request.input('amount'))
    const rawPaymentMethod = request.input('payment_method')
    const paymentMethod = isPaymentMethod(rawPaymentMethod) ? rawPaymentMethod : 'bank_transfer'
    const reference = request.input('reference')
    const notes = request.input('notes')

    try {
      const { invoice } = await invoicingService.registerPayment(
        Number(params.id),
        amount,
        paymentMethod,
        reference,
        notes
      )

      session.flash('success', `₺${amount.toLocaleString('tr-TR')} tutarında ödeme/tahsilat başarıyla işlendi.`)
      return response.redirect(`/invoicing/${invoice.id}`)
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Ödeme işlenirken bir hata oluştu.'
      session.flash('error', msg)
      return response.redirect().back()
    }
  }

  /**
   * ❌ Faturayı İptal Et
   */
  async cancel({ params, response, session }: HttpContext) {
    const invoice = await Invoice.find(params.id)

    if (invoice) {
      invoice.status = 'cancelled'
      await invoice.save()

      await audit.log({
        module: 'invoicing',
        action: 'Fatura İptal Edildi',
        summary: `"${invoice.ref}" numaralı fatura iptal edildi.`,
        entityType: 'invoice',
        entityId: invoice.id,
      })

      session.flash('warning', `"${invoice.ref}" faturası iptal edildi.`)
      return response.redirect(`/invoicing/${invoice.id}`)
    }

    return response.redirect('/invoicing')
  }

  /**
   * ⚡ Satış Siparişinden Tek Tıkla Fatura Kesme Rotası
   */
  async createFromSalesOrder({ params, response, session }: HttpContext) {
    try {
      const invoice = await invoicingService.createFromSalesOrder(Number(params.id))
      session.flash('success', `"${invoice.ref}" müşteri faturası başarıyla oluşturuldu!`)
      return response.redirect(`/invoicing/${invoice.id}`)
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Fatura oluşturulurken hata oluştu.'
      session.flash('error', msg)
      return response.redirect().back()
    }
  }

  /**
   * ⚡ Satın Alma Siparişinden Tek Tıkla Tedarikçi Faturası İşleme Rotası
   */
  async createFromPurchaseOrder({ params, response, session }: HttpContext) {
    try {
      const invoice = await invoicingService.createFromPurchaseOrder(Number(params.id))
      session.flash('success', `"${invoice.ref}" tedarikçi faturası başarıyla işlendi!`)
      return response.redirect(`/invoicing/${invoice.id}`)
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Tedarikçi faturası işlenirken hata oluştu.'
      session.flash('error', msg)
      return response.redirect().back()
    }
  }

  /**
   * 🖨️ Resmi Fatura A4 Yazdırma & PDF Görünümü
   */
  async print({ view, params, response, session }: HttpContext) {
    const invoice = await Invoice.query()
      .where('id', params.id)
      .preload('contact')
      .preload('lines')
      .first()

    if (!invoice) {
      session.flash('error', 'Fatura bulunamadı.')
      return response.redirect('/invoicing')
    }

    const formattedInvoice = {
      id: invoice.id,
      ref: invoice.ref,
      type: invoice.type,
      contactName: invoice.contact ? invoice.contact.name : 'Bilinmeyen Cari',
      contactCompany: invoice.contact?.company || '',
      contactAddress: invoice.contact ? `${invoice.contact.address || ''} ${invoice.contact.city || ''}`.trim() : '',
      contactTaxId: invoice.contact?.taxId || '—',
      date: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      status: invoice.status,
      paymentState: invoice.paymentState,
      sourceDocument: invoice.sourceDocument,
      untaxedAmount: Number(invoice.untaxedAmount) || 0,
      taxAmount: Number(invoice.taxAmount) || 0,
      totalAmount: Number(invoice.totalAmount) || 0,
      amountPaid: Number(invoice.amountPaid) || 0,
      amountResidual: Number(invoice.amountResidual) || 0,
      notes: invoice.notes,
      lines: invoice.lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        productName: l.productName,
        qty: l.qty,
        unitPrice: Number(l.unitPrice) || 0,
        taxRate: l.taxRate,
        taxAmount: Number(l.taxAmount) || 0,
        subtotal: Number(l.subtotal) || 0,
      })),
    }

    return view.render('invoicing::print', { invoice: formattedInvoice })
  }

  /**
   * 📥 GİB UBL-TR 1.2 E-Fatura / E-Arşiv XML İndir
   */
  async downloadUbl({ params, response }: HttpContext) {
    const ublTrService = (await import('../services/ubl_tr_service.ts')).default
    const { xml, filename } = await ublTrService.generateUblXml(Number(params.id))

    response.header('Content-Type', 'application/xml; charset=utf-8')
    response.header('Content-Disposition', `attachment; filename="${filename}"`)
    return response.send(xml)
  }

  /**
   * 👁️ Resmi GİB E-Fatura / E-Arşiv Görsel Önizleme
   */
  async previewUbl({ params, view, response, session }: HttpContext) {
    const invoice = await Invoice.query()
      .where('id', params.id)
      .preload('contact')
      .preload('lines')
      .preload('payments')
      .first()

    if (!invoice) {
      session.flash('error', 'Fatura bulunamadı.')
      return response.redirect('/invoicing')
    }

    const ublTrService = (await import('../services/ubl_tr_service.ts')).default
    const { xml, filename } = await ublTrService.generateUblXml(invoice.id)

    return view.render('invoicing::ubl_preview', {
      invoice,
      xml,
      filename,
      uuid: invoice.uuid,
      profileId: invoice.profileId || 'TICARIFATURA',
    })
  }
}
