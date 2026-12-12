import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import emitter from '@adonisjs/core/services/emitter'
import Contact from '../../contacts/models/contact.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import Invoice from '../../invoicing/models/invoice.ts'
import HelpdeskTicket from '../../helpdesk/models/helpdesk_ticket.ts'
import CsmTicketProfile from '../../helpdesk/models/csm_ticket_profile.ts'
import helpdeskService from '../../helpdesk/services/helpdesk_service.ts'
import { isHelpdeskPriority } from '../../helpdesk/constants.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { AuthorizationDeniedError } from '../../../app/core/security/errors.ts'
import type User from '../../base/models/user.ts'
import { DEFAULT_PORTAL_CONFIG } from '../constants.ts'

export interface PortalStats {
  openQuotes: number
  activeOrders: number
  pendingInvoices: number
  openTickets: number
}

export default class PortalController {
  /**
   * Aktif portal kullanıcısını (Cari/Müşteri) kimliği doğrulanmış kullanıcıya göre tespit eder.
   * Normal kullanıcılar yalnızca kendi e-posta adresine bağlı müşteri kaydına erişebilir.
   * Yalnızca superuser kullanıcılar önizleme amacıyla başka müşteri seçebilir.
   */
  private async getActiveCustomer(
    auth: HttpContext['auth'],
    session: HttpContext['session']
  ): Promise<Contact | null> {
    const user = (auth as any)?.user as User | undefined
    if (!user) {
      return null
    }

    if (user.isSuperuser) {
      const rawContactId = session.get(DEFAULT_PORTAL_CONFIG.sessionKey)
      const contactId = Number(rawContactId)

      if (contactId && !Number.isNaN(contactId) && contactId > 0) {
        const contact = await Contact.find(contactId)
        if (contact && contact.isCustomer) return contact
      }
    }

    const ownCustomer = await Contact.query()
      .where('email', user.email)
      .where('is_customer', true)
      .first()

    return ownCustomer
  }

  /**
   * 🏠 Müşteri Portalı Ana Gösterge Paneli (B2B Dashboard)
   */
  async dashboard({ auth, view, session }: HttpContext) {
    const user = (auth as any)?.user as User | undefined
    const customer = await this.getActiveCustomer(auth, session)
    const allCustomers = user?.isSuperuser
      ? await Contact.query().where('is_customer', true).orderBy('name', 'asc')
      : []

    if (!customer) {
      const emptyStats: PortalStats = {
        openQuotes: 0,
        activeOrders: 0,
        pendingInvoices: 0,
        openTickets: 0,
      }
      return view.render('portal::dashboard', {
        customer: null,
        allCustomers: [],
        orders: [],
        invoices: [],
        tickets: [],
        stats: emptyStats,
      })
    }

    const [orders, invoices, tickets] = await Promise.all([
      SalesOrder.query().where('contact_id', customer.id).preload('lines').orderBy('id', 'desc'),
      Invoice.query().where('contact_id', customer.id).preload('lines').orderBy('id', 'desc'),
      HelpdeskTicket.query()
        .where('customer_id', customer.id)
        .where((q) => q.whereNull('lifecycle_status').orWhereNot('lifecycle_status', 'merged'))
        .if(customer.companyId, (q) => q.where('company_id', Number(customer.companyId)))
        .preload('stage')
        .orderBy('id', 'desc'),
    ])

    const stats: PortalStats = {
      openQuotes: orders.filter((o) => o.status === 'draft' || o.status === 'sent').length,
      activeOrders: orders.filter((o) => o.status === 'confirmed').length,
      pendingInvoices: invoices.filter((i) => i.paymentState !== 'paid').length,
      openTickets: tickets.filter((t) => t.stage && !t.stage.isCloseStage).length,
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
   * 🔄 Müşteri Değiştirici (Yalnızca Superuser Önizleme Modu)
   */
  async switchContact({ auth, request, response, session }: HttpContext) {
    const user = (auth as any)?.user as User | undefined
    if (!user?.isSuperuser) {
      throw new AuthorizationDeniedError('Başka bir müşteri portalına geçiş yetkiniz bulunmuyor.')
    }

    const contactId = Number(request.input('contact_id'))
    if (contactId && !Number.isNaN(contactId) && contactId > 0) {
      const targetContact = await Contact.find(contactId)
      if (targetContact && targetContact.isCustomer) {
        session.put(DEFAULT_PORTAL_CONFIG.sessionKey, contactId)
        session.flash('success', `Portal hesabı "${targetContact.name}" olarak değiştirildi.`)
      } else {
        session.flash('error', 'Seçilen müşteri hesabı geçerli değil.')
      }
    }
    return response.redirect('/portal')
  }

  /**
   * 📄 Teklifler & Siparişler Listesi
   */
  async orders({ auth, view, session }: HttpContext) {
    const customer = await this.getActiveCustomer(auth, session)
    const orders = customer
      ? await SalesOrder.query()
          .where('contact_id', customer.id)
          .preload('lines')
          .orderBy('id', 'desc')
      : []

    return view.render('portal::orders', {
      customer,
      orders,
    })
  }

  /**
   * 👁️ Teklif / Sipariş Detayı & İnceleme
   */
  async orderDetail({ auth, params, view, session, response }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId) || orderId <= 0) {
      session.flash('error', 'Geçersiz sipariş ID.')
      return response.redirect('/portal/orders')
    }

    const customer = await this.getActiveCustomer(auth, session)
    if (!customer) return response.redirect('/portal')

    const order = await SalesOrder.query()
      .where('id', orderId)
      .where('contact_id', customer.id)
      .preload('lines')
      .first()

    if (!order) {
      session.flash('error', 'Sipariş veya teklif bulunamadı.')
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
  async signOrder({ auth, params, request, response, session }: HttpContext) {
    const orderId = Number(params.id)
    if (!orderId || Number.isNaN(orderId) || orderId <= 0) {
      session.flash('error', 'Geçersiz sipariş ID.')
      return response.redirect('/portal/orders')
    }

    const customer = await this.getActiveCustomer(auth, session)
    if (!customer) return response.redirect('/portal')

    const order = await SalesOrder.query()
      .where('id', orderId)
      .where('contact_id', customer.id)
      .preload('lines')
      .first()

    if (!order) {
      session.flash('error', 'Teklif bulunamadı.')
      return response.redirect('/portal/orders')
    }

    if (order.status === 'confirmed' || order.status === 'done') {
      session.flash('info', 'Bu teklif zaten onaylanmış durumda.')
      return response.redirect(`/portal/orders/${order.id}`)
    }

    if (order.status === 'cancelled') {
      session.flash('error', 'İptal edilmiş bir teklif onaylanamaz.')
      return response.redirect(`/portal/orders/${order.id}`)
    }

    const signerName = (request.input('signer_name') || customer.name).trim()

    order.status = 'confirmed'
    const signLog = `[Portal Onayı] ${new Date().toLocaleDateString('tr-TR')} tarihinde ${signerName} tarafından online olarak onaylandı ve imzalandı.`
    order.notes = order.notes ? `${order.notes}\n${signLog}` : signLog
    await order.save()

    for (const line of order.lines) {
      line.qtyDelivered = line.qty
      line.invoiceStatus = 'to_invoice'
      await line.save()
    }

    // ⚡ Addon'lar Arası Event Yayını (Stok Modülü Tarafından Yakalanır)
    await emitter.emit('sales:order_confirmed', {
      orderId: order.id,
      ref: order.ref,
      lines: order.lines.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        qty: Number(l.qty),
      })),
    })

    await audit.log({
      module: 'portal',
      action: 'Müşteri Teklifi Onayladı',
      summary: `[${order.ref}] nolu teklif portal üzerinden ${signerName} (${customer.company || customer.name}) tarafından onaylandı.`,
      entityType: 'sales_order',
      entityId: order.id,
    })

    session.flash(
      'success',
      `[${order.ref}] teklifi başarıyla onaylandı ve resmi siparişe dönüştürüldü! Teşekkür ederiz.`
    )
    return response.redirect(`/portal/orders/${order.id}`)
  }

  /**
   * 💰 Müşteri Faturaları & Cari Hesap
   */
  async invoices({ auth, view, session }: HttpContext) {
    const customer = await this.getActiveCustomer(auth, session)
    const invoices = customer
      ? await Invoice.query()
          .where('contact_id', customer.id)
          .preload('lines')
          .orderBy('id', 'desc')
      : []

    return view.render('portal::invoices', {
      customer,
      invoices,
    })
  }

  /**
   * 🎫 Destek Talepleri (Helpdesk Tickets)
   */
  async tickets({ auth, view, session }: HttpContext) {
    const customer = await this.getActiveCustomer(auth, session)
    const tickets = customer
      ? await HelpdeskTicket.query()
          .where('customer_id', customer.id)
          .where((q) => q.whereNull('lifecycle_status').orWhereNot('lifecycle_status', 'merged'))
          .if(customer.companyId, (q) => q.where('company_id', Number(customer.companyId)))
          .preload('stage')
          .orderBy('id', 'desc')
      : []

    return view.render('portal::tickets', {
      customer,
      tickets,
    })
  }

  /**
   * ➕ Portalden Yeni Destek Talebi Aç
   */
  async createTicket(ctx: HttpContext) {
    const { auth, request, response, session } = ctx
    const customer = await this.getActiveCustomer(auth, session)
    if (!customer) return response.redirect('/portal')

    const user = (auth as { user?: { defaultCompanyId?: number | null } })?.user
    const companyId = Number(
      customer.companyId ?? ctx.activeCompanyId ?? user?.defaultCompanyId ?? 1
    )

    const title = (request.input('title') || request.input('subject') || '').trim()
    const description = (request.input('description') || '').trim()
    const rawPriority = request.input('priority')
    const priority = isHelpdeskPriority(rawPriority)
      ? rawPriority
      : DEFAULT_PORTAL_CONFIG.ticketDefaultPriority

    if (!title) {
      session.flash('error', 'Lütfen destek talebi konusunu giriniz.')
      return response.redirect('/portal/tickets')
    }

    const defaultStage = await helpdeskService.getDefaultStage()
    const { sla, responseDeadline, resolveDeadline } =
      await helpdeskService.calculateSlaDeadlines(priority)

    const ticket = await db.transaction(async (trx) => {
      const ticketRef = await helpdeskService.generateTicketCode(trx)
      const created = await HelpdeskTicket.create(
        {
          companyId,
          workItemType: 'ticket',
          lifecycleStatus: 'new',
          channel: 'portal',
          reopenCount: 0,
          code: ticketRef,
          title,
          description: description || null,
          customerId: customer.id,
          customerName: customer.name,
          customerEmail: customer.email,
          customerPhone: customer.phone,
          stageId: defaultStage.id,
          slaId: sla?.id || null,
          priority,
          responseDeadline,
          resolveDeadline,
        },
        { client: trx }
      )

      await CsmTicketProfile.create(
        {
          companyId,
          workItemId: created.id,
          ticketType: 'question',
          tagsJson: '[]',
          ccEmailsJson: '[]',
          customFieldsJson: '{}',
          viaChannel: 'portal',
        },
        { client: trx }
      )

      return created
    })

    await audit.log({
      module: 'portal',
      action: 'Portal Destek Bileti Açıldı',
      summary: `[${ticket.code}] "${ticket.title}" talebi portal üzerinden açıldı (${customer.name}).`,
      entityType: 'helpdesk_ticket',
      entityId: ticket.id,
    })

    // 📧 Otomatik E-Posta Bildirimi
    try {
      const { default: mailService } = await import('../../base/services/mail_service.ts')
      await mailService.onTicketEvent(
        {
          id: ticket.id,
          ticketNumber: ticket.code ?? String(ticket.id),
          subject: ticket.title,
          customerName: ticket.customerName ?? undefined,
          customerEmail: ticket.customerEmail ?? undefined,
          priority: ticket.priority,
        },
        'created'
      )
    } catch {
      // sessizce devam et
    }

    session.flash(
      'success',
      `[${ticket.code}] nolu destek talebiniz müşteri hizmetlerine iletildi.`
    )
    return response.redirect('/portal/tickets')
  }
}
