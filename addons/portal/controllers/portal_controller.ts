import type { HttpContext } from '@adonisjs/core/http'
import Contact from '../../contacts/models/contact.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import Invoice from '../../invoicing/models/invoice.ts'
import HelpdeskTicket from '../../helpdesk/models/helpdesk_ticket.ts'
import HelpdeskStage from '../../helpdesk/models/helpdesk_stage.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'

export default class PortalController {
  /**
   * Aktif portal kullanıcısını (Cari/Müşteri) tespit eder.
   */
  private async getActiveCustomer(session: HttpContext['session']): Promise<Contact | null> {
    const contactId = session.get('portal_contact_id')
    if (contactId) {
      const contact = await Contact.find(contactId)
      if (contact) return contact
    }

    // Varsayılan müşteri (Örn: Mehmet Yılmaz)
    const defaultCustomer = await Contact.query().where('is_customer', true).orderBy('id', 'asc').first()
    if (defaultCustomer) {
      session.put('portal_contact_id', defaultCustomer.id)
    }
    return defaultCustomer
  }

  /**
   * 🏠 Müşteri Portalı Ana Gösterge Paneli (B2B Dashboard)
   */
  async dashboard({ view, session }: HttpContext) {
    const customer = await this.getActiveCustomer(session)
    const allCustomers = await Contact.query().where('is_customer', true).orderBy('name', 'asc')

    if (!customer) {
      return view.render('portal::dashboard', {
        customer: null,
        allCustomers: [],
        orders: [],
        invoices: [],
        tickets: [],
        stats: { openQuotes: 0, activeOrders: 0, pendingInvoices: 0, openTickets: 0 },
      })
    }

    const [orders, invoices, tickets] = await Promise.all([
      SalesOrder.query().where('contact_id', customer.id).preload('lines').orderBy('id', 'desc'),
      Invoice.query().where('contact_id', customer.id).preload('lines').orderBy('id', 'desc'),
      HelpdeskTicket.query().where('customer_id', customer.id).preload('stage').orderBy('id', 'desc'),
    ])

    const stats = {
      openQuotes: orders.filter((o) => o.status === 'draft' || o.status === 'sent').length,
      activeOrders: orders.filter((o) => o.status === 'confirmed').length,
      pendingInvoices: invoices.filter((i) => i.paymentState !== 'paid').length,
      openTickets: tickets.filter((t) => t.stage && t.stage.name !== 'Çözüldü' && t.stage.name !== 'Kapandı').length,
    }

    return view.render('portal::dashboard', {
      customer,
      allCustomers,
      orders,
      invoices,
      tickets,
      stats,
    })
  }

  /**
   * 🔄 Müşteri Değiştirici (Demo Amaçlı Portal Girişi)
   */
  async switchContact({ request, response, session }: HttpContext) {
    const contactId = Number(request.input('contact_id'))
    if (contactId) {
      session.put('portal_contact_id', contactId)
      session.flash('success', 'Portal müşteri hesabı değiştirildi.')
    }
    return response.redirect('/portal')
  }

  /**
   * 📄 Teklifler & Siparişler Listesi
   */
  async orders({ view, session }: HttpContext) {
    const customer = await this.getActiveCustomer(session)
    const orders = customer
      ? await SalesOrder.query().where('contact_id', customer.id).preload('lines').orderBy('id', 'desc')
      : []

    return view.render('portal::orders', {
      customer,
      orders,
    })
  }

  /**
   * 👁️ Teklif / Sipariş Detayı & İnceleme
   */
  async orderDetail({ params, view, session, response }: HttpContext) {
    const customer = await this.getActiveCustomer(session)
    if (!customer) return response.redirect('/portal')

    const order = await SalesOrder.query()
      .where('id', params.id)
      .where('contact_id', customer.id)
      .preload('lines')
      .first()

    if (!order) {
      session.flash('error', 'Sipariş bulunamadı.')
      return response.redirect('/portal/orders')
    }

    return view.render('portal::order_detail', {
      customer,
      order,
    })
  }

  /**
   * ✍️ Online Teklif İmzala & Siparişe Dönüştür (Sign Quotation)
   */
  async signOrder({ params, request, response, session }: HttpContext) {
    const customer = await this.getActiveCustomer(session)
    if (!customer) return response.redirect('/portal')

    const order = await SalesOrder.query()
      .where('id', params.id)
      .where('contact_id', customer.id)
      .first()

    if (!order) {
      session.flash('error', 'Teklif bulunamadı.')
      return response.redirect('/portal/orders')
    }

    const signerName = (request.input('signer_name') || customer.name).trim()

    order.status = 'confirmed'
    order.notes = (order.notes ? order.notes + '\n' : '') + `[Portal Onayı] ${new Date().toLocaleDateString('tr-TR')} tarihinde ${signerName} tarafından online olarak onaylandı ve imzalandı.`
    await order.save()

    await audit.log({
      module: 'portal',
      action: 'Müşteri Teklifi Onayladı',
      summary: `[${order.ref}] nolu teklif portal üzerinden ${signerName} (${customer.company || customer.name}) tarafından onaylandı.`,
      entityType: 'sales_order',
      entityId: order.id,
    })

    session.flash('success', `[${order.ref}] teklifi başarıyla onaylandı ve resmi siparişe dönüştürüldü! Teşekkür ederiz.`)
    return response.redirect(`/portal/orders/${order.id}`)
  }

  /**
   * 💰 Müşteri Faturaları & Cari Hesap
   */
  async invoices({ view, session }: HttpContext) {
    const customer = await this.getActiveCustomer(session)
    const invoices = customer
      ? await Invoice.query().where('contact_id', customer.id).preload('lines').orderBy('id', 'desc')
      : []

    return view.render('portal::invoices', {
      customer,
      invoices,
    })
  }

  /**
   * 🎫 Destek Talepleri (Helpdesk Tickets)
   */
  async tickets({ view, session }: HttpContext) {
    const customer = await this.getActiveCustomer(session)
    const tickets = customer
      ? await HelpdeskTicket.query().where('customer_id', customer.id).preload('stage').orderBy('id', 'desc')
      : []

    return view.render('portal::tickets', {
      customer,
      tickets,
    })
  }

  /**
   * ➕ Portalden Yeni Destek Talebi Aç
   */
  async createTicket({ request, response, session }: HttpContext) {
    const customer = await this.getActiveCustomer(session)
    if (!customer) return response.redirect('/portal')

    const title = (request.input('title') || request.input('subject') || '').trim()
    const description = (request.input('description') || '').trim()
    const priority = request.input('priority') || 'medium'

    if (!title) {
      session.flash('error', 'Lütfen destek talebi konusunu giriniz.')
      return response.redirect('/portal/tickets')
    }

    const firstStage = await HelpdeskStage.query().orderBy('sequence', 'asc').first()
    const ticketRef = await generateSequence(HelpdeskTicket, {
      prefix: 'TICK',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'code',
    })

    const ticket = await HelpdeskTicket.create({
      code: ticketRef,
      title,
      description,
      customerId: customer.id,
      customerName: customer.name,
      customerEmail: customer.email,
      customerPhone: customer.phone,
      stageId: firstStage?.id || 1,
      priority,
    })

    await audit.log({
      module: 'portal',
      action: 'Portal Destek Bileti Açıldı',
      summary: `[${ticket.code}] "${ticket.title}" talebi portal üzerinden açıldı (${customer.name}).`,
      entityType: 'helpdesk_ticket',
      entityId: ticket.id,
    })

    session.flash('success', `[${ticket.code}] nolu destek talebiniz müşteri hizmetlerine iletildi.`)
    return response.redirect('/portal/tickets')
  }
}
