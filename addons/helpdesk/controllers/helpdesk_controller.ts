import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import HelpdeskStage from '../models/helpdesk_stage.ts'
import HelpdeskSla from '../models/helpdesk_sla.ts'
import Contact from '../../contacts/models/contact.ts'
import helpdeskService from '../services/helpdesk_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import {
  isHelpdeskPriority,
  HELPDESK_PRIORITY_DEFINITIONS,
  HELPDESK_DEFAULT_ASSIGNEE,
  HELPDESK_DEFAULT_SLA_POLICIES,
} from '../constants.ts'
import { applySearch } from '../../../app/utils/query_helper.ts'

export default class HelpdeskController {
  /**
   * 🎫 Destek Masası - Bilet Listesi
   */
  async index({ view, request }: HttpContext) {
    const stageFilter = request.input('stage')
    const rawPriority = request.input('priority')
    const priorityFilter = isHelpdeskPriority(rawPriority) ? rawPriority : undefined
    const searchQuery = (request.input('q') || '').trim()

    const [stages, metrics] = await Promise.all([
      HelpdeskStage.query().orderBy('sequence', 'asc'),
      helpdeskService.getMetrics(),
    ])

    let query = HelpdeskTicket.query()
      .preload('stage')
      .preload('sla')
      .preload('customer')
      .orderBy('createdAt', 'desc')

    if (stageFilter) {
      query = query.where('stageId', Number(stageFilter))
    }

    if (priorityFilter) {
      query = query.where('priority', priorityFilter)
    }

    if (searchQuery) {
      query = applySearch(query, searchQuery, ['title', 'code', 'customerName'])
    }

    const tickets = await query

    return view.render('helpdesk::index', {
      tickets,
      stages,
      metrics,
      currentStage: stageFilter,
      currentPriority: priorityFilter,
      searchQuery,
      priorities: HELPDESK_PRIORITY_DEFINITIONS,
    })
  }

  /**
   * ➕ Yeni Bilet Oluşturma Formu
   */
  async create({ view }: HttpContext) {
    const [customers, slas, stages] = await Promise.all([
      Contact.query().where('isCustomer', true).orderBy('name', 'asc'),
      HelpdeskSla.query().orderBy('id', 'asc'),
      HelpdeskStage.query().orderBy('sequence', 'asc'),
    ])

    return view.render('helpdesk::form', {
      ticket: null,
      customers,
      slas,
      stages,
      priorities: HELPDESK_PRIORITY_DEFINITIONS,
    })
  }

  /**
   * 💾 Yeni Bilet Kaydet
   */
  async store({ request, response, session }: HttpContext) {
    const title = (request.input('title') || '').trim()
    const description = (request.input('description') || '').trim() || null
    const rawPriority = request.input('priority')
    const priority = isHelpdeskPriority(rawPriority) ? rawPriority : 'medium'
    const customerId = request.input('customer_id') ? Number(request.input('customer_id')) : null
    const assignedTo = (request.input('assigned_to') || '').trim() || HELPDESK_DEFAULT_ASSIGNEE

    if (!title) {
      session.flash('error', 'Talep başlığı zorunludur.')
      return response.redirect().back()
    }

    let customerName = (request.input('customer_name') || '').trim() || null
    let customerEmail = (request.input('customer_email') || '').trim() || null
    let customerPhone = (request.input('customer_phone') || '').trim() || null

    if (customerId) {
      const contact = await Contact.find(customerId)
      if (contact) {
        customerName = contact.name
        customerEmail = contact.email
        customerPhone = contact.phone
      }
    }

    const defaultStage = await helpdeskService.getDefaultStage()
    const { sla, responseDeadline, resolveDeadline } =
      await helpdeskService.calculateSlaDeadlines(priority)

    const ticket = await db.transaction(async (trx) => {
      const code = await helpdeskService.generateTicketCode(trx)
      return await HelpdeskTicket.create(
        {
          code,
          title,
          description,
          customerId,
          customerName,
          customerEmail,
          customerPhone,
          assignedTo,
          stageId: defaultStage.id,
          slaId: sla?.id || null,
          priority,
          responseDeadline,
          resolveDeadline,
        },
        { client: trx }
      )
    })

    await audit.log({
      module: 'helpdesk',
      action: 'Destek Bileti Açıldı',
      summary: `[${ticket.code}] "${ticket.title}" destek talebi kaydedildi.`,
      details: `Müşteri: ${ticket.customerName || 'Bilinmiyor'}, Öncelik: ${ticket.priority.toUpperCase()}`,
      entityType: 'helpdesk_ticket',
      entityId: ticket.id,
    })

    // 📧 Otomatik E-Posta Bildirimi (Non-blocking)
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
      // Mail hatası bilet kaydını engellemez
    }

    session.flash('success', `[${ticket.code}] Destek bileti başarıyla oluşturuldu.`)
    return response.redirect(`/helpdesk/${ticket.id}`)
  }

  /**
   * 🔍 Bilet Detayı ve Süreç Takibi
   */
  async show({ view, params, response, session }: HttpContext) {
    const ticketId = Number(params.id)
    if (!ticketId) {
      session.flash('error', 'Geçersiz destek bileti numarası.')
      return response.redirect('/helpdesk')
    }

    const ticket = await HelpdeskTicket.query()
      .where('id', ticketId)
      .preload('stage')
      .preload('sla')
      .preload('customer')
      .first()

    if (!ticket) {
      session.flash('error', 'Destek bileti bulunamadı.')
      return response.redirect('/helpdesk')
    }

    const [stages, customers, slas, auditLogs] = await Promise.all([
      HelpdeskStage.query().orderBy('sequence', 'asc'),
      Contact.query().where('isCustomer', true).orderBy('name', 'asc'),
      HelpdeskSla.query().orderBy('id', 'asc'),
      audit.getForEntity('helpdesk_ticket', ticket.id),
    ])

    return view.render('helpdesk::form', {
      ticket,
      stages,
      customers,
      slas,
      auditLogs,
      priorities: HELPDESK_PRIORITY_DEFINITIONS,
    })
  }

  /**
   * ✏️ Bilet Güncelle & Aşama / Çözüm Kaydet (Şirket İzoleli + Merged Korumalı)
   */
  async update(ctx: HttpContext) {
    const { request, params, response, session } = ctx
    const user = (ctx.auth as { user?: { defaultCompanyId?: number | null } })?.user
    const companyId =
      ctx.executionContext?.companyId ?? ctx.activeCompanyId ?? user?.defaultCompanyId ?? null

    const ticketId = Number(params.id)
    const ticket =
      ticketId && companyId
        ? await HelpdeskTicket.query()
            .where('id', ticketId)
            .where('company_id', Number(companyId))
            .first()
        : null

    if (!ticket) {
      session.flash('error', 'Destek bileti bulunamadı veya bu şirkete ait değil.')
      return response.redirect('/helpdesk')
    }

    if (ticket.lifecycleStatus === 'merged') {
      session.flash('error', 'Birleştirilmiş bir kayıt üzerinde değişiklik yapılamaz.')
      return response.redirect(`/helpdesk/${ticket.id}`)
    }

    const stageId = Number(request.input('stage_id')) || ticket.stageId
    const rawPriority = request.input('priority')
    const priority = isHelpdeskPriority(rawPriority) ? rawPriority : ticket.priority
    const assignedTo = (request.input('assigned_to') || '').trim() || ticket.assignedTo
    const resolutionNotes = (request.input('resolution_notes') || '').trim() || null
    const title = (request.input('title') || ticket.title).trim()
    const description = request.input('description') ?? ticket.description

    const oldStageId = ticket.stageId
    const newStage = await HelpdeskStage.find(stageId)

    ticket.merge({
      title,
      description,
      stageId,
      priority,
      assignedTo,
      resolutionNotes,
    })

    // Aşama kapandıysa resolved_at / closed_at doldur
    const isNowClosed = Boolean(newStage?.isCloseStage)
    if (isNowClosed && !ticket.resolvedAt) {
      ticket.resolvedAt = DateTime.now()
      ticket.closedAt = DateTime.now()
    }

    await ticket.save()

    if (oldStageId !== stageId) {
      await audit.log({
        module: 'helpdesk',
        action: 'Aşama Değiştirildi',
        summary: `[${ticket.code}] Aşaması "${newStage?.name}" olarak güncellendi.`,
        entityType: 'helpdesk_ticket',
        entityId: ticket.id,
      })

      // 📧 Çözüldüğünde bildirim gönder
      if (isNowClosed) {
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
            'resolved'
          )
        } catch {
          // Mail hatası bilet güncellemesini engellemez
        }
      }
    }

    session.flash('success', `[${ticket.code}] Destek bileti güncellendi.`)
    return response.redirect(`/helpdesk/${ticket.id}`)
  }

  /**
   * ⏱️ SLA Hedefleri & Kuralları Listesi
   */
  async slaIndex({ view }: HttpContext) {
    let slas = await HelpdeskSla.query().orderBy('id', 'asc')

    if (!slas.length) {
      await HelpdeskSla.createMany(
        HELPDESK_DEFAULT_SLA_POLICIES.map((p) => ({
          name: p.name,
          priority: p.priority,
          targetResponseHours: p.targetResponseHours,
          targetResolveHours: p.targetResolveHours,
          description: p.description,
        }))
      )
      slas = await HelpdeskSla.query().orderBy('id', 'asc')
    }

    return view.render('helpdesk::sla', { slas })
  }

  /**
   * ⚙️ Helpdesk Ayarları (URL tab parametresi: ?tab=stages, ?tab=general)
   */
  async settings({ view, request }: HttpContext) {
    const [stages, slas] = await Promise.all([
      HelpdeskStage.query().orderBy('sequence', 'asc'),
      HelpdeskSla.query().orderBy('id', 'asc'),
    ])

    const currentTab = request.input('tab', 'stages')

    return view.render('helpdesk::settings', { stages, slas, currentTab })
  }
}
