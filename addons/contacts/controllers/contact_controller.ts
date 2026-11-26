import type { HttpContext } from '@adonisjs/core/http'
import Contact from '../models/contact.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import { isContactType, CONTACT_ROLE_DEFINITIONS, type LedgerDocumentType } from '../constants.ts'

export default class ContactController {
  /**
   * List contacts with search & smart role filters (Odoo res.partner pattern)
   */
  async index({ view, request, response }: HttpContext) {
    const searchQuery = request.input('q', '').trim()
    const typeFilter = request.input('type', '')
    const roleFilter = request.input('role', '')

    let query = Contact.query().orderBy('name', 'asc')

    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('name', `%${searchQuery}%`)
          .orWhereILike('company', `%${searchQuery}%`)
          .orWhereILike('email', `%${searchQuery}%`)
          .orWhereILike('phone', `%${searchQuery}%`)
          .orWhereILike('city', `%${searchQuery}%`)
      })
    }

    if (typeFilter === 'individual' || typeFilter === 'company') {
      query = query.where('type', typeFilter)
    }

    // Customer & Vendor/Supplier filters
    if (typeFilter === 'customer' || roleFilter === 'customer') {
      query = query.where('is_customer', true)
    } else if (
      typeFilter === 'vendor' ||
      typeFilter === 'supplier' ||
      roleFilter === 'supplier' ||
      roleFilter === 'vendor'
    ) {
      query = query.where('is_supplier', true)
    }

    if (request.input('export') === 'csv') {
      const allContacts = await query
      return sendCsvExport(
        response,
        'cariler',
        [
          { header: 'ID', value: (c) => c.id },
          { header: 'Ad Soyad / Unvan', value: (c) => c.name },
          { header: 'Şirket', value: (c) => c.company || '' },
          { header: 'Tür', value: (c) => c.type },
          { header: 'E-posta', value: (c) => c.email || '' },
          { header: 'Telefon', value: (c) => c.phone || '' },
          { header: 'Şehir', value: (c) => c.city || '' },
          { header: 'Vergi / TC No', value: (c) => c.taxId || '' },
          { header: 'Müşteri', value: (c) => Boolean(c.isCustomer) },
          { header: 'Tedarikçi', value: (c) => Boolean(c.isSupplier) },
        ],
        allContacts
      )
    }

    const paginated = await paginateQuery(query, parsePagination(request))

    // Format contacts with array tags and boolean roles
    const contacts = paginated.data.map((c) => ({
      id: c.id,
      name: c.name,
      company: c.company,
      type: c.type,
      email: c.email,
      phone: c.phone,
      city: c.city,
      address: c.address,
      website: c.website,
      taxId: c.taxId,
      isCustomer: Boolean(c.isCustomer),
      isSupplier: Boolean(c.isSupplier),
      tags: c.tags
        ? c.tags
            .split(',')
            .map((t) => t.trim())
            .filter((t) => t.length > 0)
        : [],
    }))

    return view.render('contacts::list', {
      contacts,
      pagination: paginated.meta,
      searchQuery,
      typeFilter,
      roleFilter,
    })
  }

  /**
   * Render create form
   */
  async create({ view }: HttpContext) {
    return view.render('contacts::form', {
      contact: {
        isCustomer: true,
        isSupplier: false,
        type: 'individual',
      },
    })
  }

  /**
   * Save new contact + Otomatik Audit Log
   */
  async store({ request, response, session }: HttpContext) {
    const data = request.only([
      'name',
      'company',
      'type',
      'email',
      'phone',
      'city',
      'address',
      'website',
      'tax_id',
      'tags',
      'notes',
    ])

    if (!data.name || data.name.trim() === '') {
      session.flash('error', 'Lütfen geçerli bir kişi veya firma adı girin.')
      return response.redirect().back()
    }

    const isCustomer =
      request.input('is_customer') === 'on' ||
      request.input('is_customer') === '1' ||
      request.input('is_customer') === true
    const isSupplier =
      request.input('is_supplier') === 'on' ||
      request.input('is_supplier') === '1' ||
      request.input('is_supplier') === true

    const contact = await Contact.create({
      name: data.name.trim(),
      company: data.company ? data.company.trim() : null,
      type: isContactType(data.type) ? data.type : 'individual',
      email: data.email ? data.email.trim() : null,
      phone: data.phone ? data.phone.trim() : null,
      city: data.city ? data.city.trim() : null,
      address: data.address ? data.address.trim() : null,
      website: data.website ? data.website.trim() : null,
      taxId: data.tax_id ? data.tax_id.trim() : null,
      tags: data.tags ? data.tags.trim() : null,
      notes: data.notes ? data.notes.trim() : null,
      isCustomer,
      isSupplier,
    })

    const roles: string[] = []
    if (isCustomer) roles.push(CONTACT_ROLE_DEFINITIONS.customer.label)
    if (isSupplier) roles.push(CONTACT_ROLE_DEFINITIONS.supplier.label)

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'contacts',
      action: 'Cari Eklendi',
      summary: `"${contact.name}" rehbere yeni cari kart olarak kaydedildi.`,
      details: `Roller: ${roles.join(', ') || 'Tanımsız'}, Şirket: ${contact.company || '—'}, Şehir: ${contact.city || '—'}`,
      entityType: 'contact',
      entityId: contact.id,
    })

    session.flash('success', `${contact.name} başarıyla rehbere kaydedildi.`)
    return response.redirect(`/contacts`)
  }

  /**
   * Render edit / show form
   */
  async show({ view, params, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)

    if (!contact) {
      session.flash('error', 'Aradığınız kişi kaydı bulunamadı.')
      return response.redirect('/contacts')
    }

    const formatted = {
      id: contact.id,
      name: contact.name,
      company: contact.company,
      type: contact.type,
      email: contact.email,
      phone: contact.phone,
      city: contact.city,
      address: contact.address,
      website: contact.website,
      taxId: contact.taxId,
      isCustomer: Boolean(contact.isCustomer),
      isSupplier: Boolean(contact.isSupplier),
      tags: contact.tags ? contact.tags.split(',').map((t) => t.trim()) : [],
      notes: contact.notes,
    }

    return view.render('contacts::form', { contact: formatted })
  }

  /**
   * Update existing contact + Otomatik Audit Log
   */
  async update({ request, params, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)

    if (!contact) {
      session.flash('error', 'Güncellenecek kişi kaydı bulunamadı.')
      return response.redirect('/contacts')
    }

    const data = request.only([
      'name',
      'company',
      'type',
      'email',
      'phone',
      'city',
      'address',
      'website',
      'tax_id',
      'tags',
      'notes',
    ])

    if (!data.name || data.name.trim() === '') {
      session.flash('error', 'Kişi adı boş bırakılamaz.')
      return response.redirect().back()
    }

    const isCustomer =
      request.input('is_customer') === 'on' ||
      request.input('is_customer') === '1' ||
      request.input('is_customer') === true
    const isSupplier =
      request.input('is_supplier') === 'on' ||
      request.input('is_supplier') === '1' ||
      request.input('is_supplier') === true

    contact.merge({
      name: data.name.trim(),
      company: data.company ? data.company.trim() : null,
      type: isContactType(data.type) ? data.type : 'individual',
      email: data.email ? data.email.trim() : null,
      phone: data.phone ? data.phone.trim() : null,
      city: data.city ? data.city.trim() : null,
      address: data.address ? data.address.trim() : null,
      website: data.website ? data.website.trim() : null,
      taxId: data.tax_id ? data.tax_id.trim() : null,
      tags: data.tags ? data.tags.trim() : null,
      notes: data.notes ? data.notes.trim() : null,
      isCustomer,
      isSupplier,
    })

    await contact.save()

    const roles: string[] = []
    if (isCustomer) roles.push(CONTACT_ROLE_DEFINITIONS.customer.label)
    if (isSupplier) roles.push(CONTACT_ROLE_DEFINITIONS.supplier.label)

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'contacts',
      action: 'Cari Güncellendi',
      summary: `"${contact.name}" cari bilgileri güncellendi.`,
      details: `Roller: ${roles.join(', ') || 'Tanımsız'}, E-Posta: ${contact.email || '—'}, Şehir: ${contact.city || '—'}`,
      entityType: 'contact',
      entityId: contact.id,
    })

    session.flash('success', `${contact.name} bilgileri başarıyla güncellendi.`)
    return response.redirect(`/contacts`)
  }

  /**
   * Delete contact + İlişkisel Veri Bütünlüğü Kalkanı + Otomatik Audit Log
   */
  async destroy({ params, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)

    if (!contact) {
      session.flash('error', 'Silinecek kişi bulunamadı.')
      return response.redirect('/contacts')
    }

    const { referenceGuard } = await import('../../../app/core/utils/reference_guard.ts')

    // 🛡️ Modül sınırlarına saygılı bütünlük kalkanı (her aktif modül kendi korumasını kaydeder)
    const blockingRefs = await referenceGuard.findBlockingReferences('contact', contact.id)

    if (blockingRefs.length > 0) {
      const refSummary = blockingRefs.map((b) => `${b.label} (${b.count})`).join(', ')
      session.flash(
        'error',
        `"${contact.name}" carisine ait ilişkili kayıtlar bulunduğu için bu kart silinemez: ${refSummary}.`
      )
      return response.redirect('/contacts')
    }

    const name = contact.name
    await contact.delete()

    // 📜 Çekirdek Loglama
    await audit.log({
      module: 'contacts',
      action: 'Cari Silindi',
      summary: `"${name}" cari kartı rehberden silindi.`,
      entityType: 'contact',
      entityId: Number(params.id),
    })

    session.flash('success', `${name} rehberden silindi.`)
    return response.redirect('/contacts')
  }

  /**
   * 📄 Cari Hesap Ekstresi (Partner Ledger & Finansal Hesap Dökümü)
   */
  async statement({ params, view, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)
    if (!contact) {
      session.flash('error', 'Cari hesap bulunamadı.')
      return response.redirect('/contacts')
    }

    const { ledgerItems, totalDebit, totalCredit, balance, openInvoicesCount } =
      await this.getLedgerData(contact.id)

    return view.render('contacts::statement', {
      contact,
      ledgerItems,
      totalDebit,
      totalCredit,
      balance,
      openInvoicesCount,
    })
  }

  /**
   * 🖨️ Resmi Cari Hesap Ekstresi A4 Yazdırma / PDF
   */
  async printStatement({ params, view, response, session }: HttpContext) {
    const contact = await Contact.find(params.id)
    if (!contact) {
      session.flash('error', 'Cari hesap bulunamadı.')
      return response.redirect('/contacts')
    }

    const { ledgerItems, totalDebit, totalCredit, balance, openInvoicesCount } =
      await this.getLedgerData(contact.id)

    return view.render('contacts::statement_print', {
      contact,
      ledgerItems,
      totalDebit,
      totalCredit,
      balance,
      openInvoicesCount,
      printedAt: new Date().toLocaleString('tr-TR'),
    })
  }

  /**
   * 📊 Cari ekstre hareketlerini derleyen yardımcı fonksiyon
   */
  private async getLedgerData(contactId: number) {
    // Dinamik import ile döngüsel bağımlılıkları engelle
    const { default: Invoice } = await import('../../invoicing/models/invoice.ts')
    const { default: InvoicePayment } = await import('../../invoicing/models/invoice_payment.ts')

    const invoices = await Invoice.query()
      .where('contact_id', contactId)
      .where('status', '!=', 'cancelled')
      .orderBy('invoice_date', 'asc')
      .orderBy('id', 'asc')

    const invoiceIds = invoices.map((inv) => inv.id)
    const payments =
      invoiceIds.length > 0
        ? await InvoicePayment.query()
            .whereIn('invoice_id', invoiceIds)
            .orderBy('payment_date', 'asc')
            .orderBy('id', 'asc')
        : []

    interface LedgerEntry {
      date: string
      documentType: LedgerDocumentType
      ref: string
      description: string
      debit: number // Borç
      credit: number // Alacak
      balance: number // Yürüyen Bakiye
      rawDate: string
    }

    const rawEntries: LedgerEntry[] = []

    // 1. Faturaları ekle
    for (const inv of invoices) {
      const isCustomer = inv.type === 'out_invoice'
      const amount = Number(inv.totalAmount) || 0
      rawEntries.push({
        date: inv.invoiceDate,
        rawDate: inv.invoiceDate,
        documentType: isCustomer ? 'invoice' : 'bill',
        ref: inv.ref,
        description: isCustomer
          ? `Müşteri Satış Faturası (${inv.sourceDocument || 'Doğrudan'})`
          : `Tedarikçi Alış Faturası (${inv.sourceDocument || 'Doğrudan'})`,
        debit: isCustomer ? amount : 0,
        credit: isCustomer ? 0 : amount,
        balance: 0,
      })
    }

    // 2. Ödemeleri ekle
    const invMap = new Map(invoices.map((i) => [i.id, i]))
    for (const pay of payments) {
      const parentInv = invMap.get(pay.invoiceId)
      const isCustomer = parentInv ? parentInv.type === 'out_invoice' : true
      const amount = Number(pay.amount) || 0

      rawEntries.push({
        date: pay.paymentDate,
        rawDate: pay.paymentDate,
        documentType: 'payment',
        ref: pay.reference || `PAY-${pay.id}`,
        description: isCustomer
          ? `Tahsilat Alındı (${parentInv?.ref || ''} - ${pay.paymentMethod})`
          : `Tedarikçiye Ödeme Yapıldı (${parentInv?.ref || ''} - ${pay.paymentMethod})`,
        debit: isCustomer ? 0 : amount,
        credit: isCustomer ? amount : 0,
        balance: 0,
      })
    }

    // Tarihe göre kronolojik sırala
    rawEntries.sort((a, b) => a.rawDate.localeCompare(b.rawDate))

    // Yürüyen bakiye hesapla
    let runningBalance = 0
    let totalDebit = 0
    let totalCredit = 0

    const ledgerItems = rawEntries.map((item) => {
      totalDebit += item.debit
      totalCredit += item.credit
      runningBalance = runningBalance + item.debit - item.credit
      return {
        ...item,
        balance: runningBalance,
      }
    })

    const openInvoicesCount = invoices.filter((i) => i.paymentState !== 'paid').length

    return {
      ledgerItems,
      totalDebit,
      totalCredit,
      balance: runningBalance,
      openInvoicesCount,
    }
  }
}
