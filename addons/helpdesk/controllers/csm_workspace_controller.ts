import { randomUUID } from 'node:crypto'
import { basename, resolve } from 'node:path'
import type { HttpContext } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import { AuthorizationDeniedError } from '../../../app/core/security/errors.ts'
import { authorization } from '../../../app/core/security/authorization_service.ts'
import HelpdeskStage from '../models/helpdesk_stage.ts'
import HelpdeskSla from '../models/helpdesk_sla.ts'
import HelpdeskTicket, {
  type CsmLifecycleStatus,
  type CsmWorkItemType,
} from '../models/helpdesk_ticket.ts'
import Contact from '../../contacts/models/contact.ts'
import Company from '../../base/models/company.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import CsmQueue from '../models/csm_queue.ts'
import CsmAgentProfile from '../models/csm_agent_profile.ts'
import CsmSlaInstance from '../models/csm_sla_instance.ts'
import CsmOlaInstance from '../models/csm_ola_instance.ts'
import CsmRoutingDecision from '../models/csm_routing_decision.ts'
import entitlementService from '../services/entitlement_service.ts'
import queueService from '../services/queue_service.ts'
import helpdeskService from '../services/helpdesk_service.ts'
import workItemService from '../services/work_item_service.ts'
import caseLifecycleService, {
  CSM_LIFECYCLE_META,
  CaseLifecycleService,
} from '../services/case_lifecycle_service.ts'
import ticketOperationsService from '../services/ticket_operations_service.ts'
import caseTaskService from '../services/case_task_service.ts'
import conversationService from '../services/conversation_service.ts'
import caseMergeService from '../services/case_merge_service.ts'
import { isHelpdeskPriority, HELPDESK_PRIORITY_DEFINITIONS } from '../constants.ts'
import type { CsmCaseType } from '../models/csm_case_profile.ts'
import type { CsmTicketType } from '../models/csm_ticket_profile.ts'
import type { CsmCaseTaskStatus } from '../models/csm_case_task.ts'
import type { CsmMessageVisibility } from '../models/csm_message.ts'

export default class CsmWorkspaceController {
  private async resolveCompanyId(ctx: HttpContext): Promise<number> {
    const user = (
      ctx.auth as { user?: { defaultCompanyId?: number | null; isSuperuser?: boolean } }
    )?.user
    const companyId =
      ctx.executionContext?.companyId ?? ctx.activeCompanyId ?? user?.defaultCompanyId ?? null

    if (companyId && !Number.isNaN(Number(companyId)) && Number(companyId) > 0) {
      return Number(companyId)
    }

    // Global superuser without a bound defaultCompanyId falls back to the first registered company
    if (user?.isSuperuser) {
      const firstCompany = await Company.query().orderBy('id', 'asc').select('id').first()
      return firstCompany?.id ?? 1
    }

    throw new AuthorizationDeniedError(
      'Aktif şirket bağlamı doğrulanamadı. İşlem güvenlik nedeniyle reddedildi.'
    )
  }

  private getActor(auth: HttpContext['auth']): { id: number | null; name: string } {
    const user = (auth as { user?: { id?: number; fullName?: string; email?: string } })?.user
    return {
      id: user?.id || null,
      name: user?.fullName || user?.email || 'Destek Temsilcisi',
    }
  }

  /**
   * 1. Work Item Center (List + Drag & Drop Core Kanban)
   */
  async index(ctx: HttpContext) {
    const { view, request } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const rawType = String(request.input('type', 'all'))
    const workItemType: CsmWorkItemType | 'all' =
      rawType === 'case' || rawType === 'ticket' ? rawType : 'all'
    const stageFilter = request.input('stage') ? Number(request.input('stage')) : undefined
    const rawPriority = request.input('priority')
    const priorityFilter = isHelpdeskPriority(rawPriority) ? rawPriority : undefined
    const searchQuery = String(request.input('q', '')).trim()
    const page = Number(request.input('page', 1))
    const perPage = Number(request.input('per_page', 25))

    const [stages, metrics, paginated, customers, employees] = await Promise.all([
      HelpdeskStage.query().orderBy('sequence', 'asc'),
      helpdeskService.getMetrics(companyId),
      workItemService.list({
        companyId,
        workItemType,
        stageId: stageFilter,
        priority: priorityFilter,
        search: searchQuery,
        page,
        perPage,
      }),
      Contact.query()
        .where('is_customer', true)
        .where((q) => q.where('company_id', companyId).orWhereNull('company_id'))
        .orderBy('name', 'asc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    const items = paginated.all()
    const kanbanColumns = await workItemService.buildKanbanColumns(companyId, stages, items)

    return view.render('helpdesk::index', {
      tickets: items,
      pagination: paginated.getMeta(),
      stages,
      metrics,
      kanbanColumns,
      customers,
      employees,
      workItemType,
      currentStage: stageFilter ? String(stageFilter) : '',
      currentPriority: priorityFilter || '',
      searchQuery,
      priorities: HELPDESK_PRIORITY_DEFINITIONS,
      lifecycleMeta: CSM_LIFECYCLE_META,
    })
  }

  /**
   * 2. Three-Panel Agent Workspace (/helpdesk/workspace & /helpdesk/:id)
   */
  async workspace(ctx: HttpContext) {
    const { params, view, request, session, response } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const searchQuery = String(request.input('q', '')).trim()
    const rawType = String(request.input('type', 'all'))
    const workItemType: CsmWorkItemType | 'all' =
      rawType === 'case' || rawType === 'ticket' ? rawType : 'all'

    const [listResult, stages, employees, queues, agents] = await Promise.all([
      workItemService.list({
        companyId,
        workItemType,
        search: searchQuery,
        page: 1,
        perPage: 50,
      }),
      HelpdeskStage.query().orderBy('sequence', 'asc'),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
      CsmQueue.query()
        .where('company_id', companyId)
        .where('is_active', true)
        .orderBy('name', 'asc'),
      CsmAgentProfile.query()
        .where('company_id', companyId)
        .where('is_active', true)
        .orderBy('display_name', 'asc'),
      CsmQueue.query()
        .where('company_id', companyId)
        .where('is_active', true)
        .orderBy('name', 'asc'),
      CsmAgentProfile.query()
        .where('company_id', companyId)
        .where('is_active', true)
        .orderBy('display_name', 'asc'),
    ])

    const queueItems = listResult.all()
    const requestedId = params.id ? Number(params.id) : queueItems[0]?.id || null

    let activeItem: HelpdeskTicket | null = null
    let messages: Awaited<ReturnType<typeof conversationService.listAgentTimeline>> = []
    let allowedTransitions: { status: CsmLifecycleStatus; label: string }[] = []
    let mergeCandidates: HelpdeskTicket[] = []
    let slaInstances: CsmSlaInstance[] = []
    let olaInstances: CsmOlaInstance[] = []
    let routingDecisions: CsmRoutingDecision[] = []
    let entitlementValidation: Awaited<
      ReturnType<typeof entitlementService.validateForCustomer>
    > | null = null

    if (requestedId) {
      try {
        activeItem = await workItemService.findScopedOrFail(requestedId, companyId)

        // Enforce server-side private queue authorization if the work item is in a private queue
        if (activeItem.queueId) {
          const user = (ctx.auth as { user?: { id?: number; isSuperuser?: boolean } })?.user
          let isSupervisor = Boolean(user?.isSuperuser)
          if (!isSupervisor && user) {
            const perms = await authorization.getUserPermissions(user as never, companyId)
            isSupervisor = perms.has('helpdesk.supervisor.view')
          }
          await queueService.assertQueueAccess(activeItem.queueId, companyId, {
            userId: user?.id ?? null,
            isSupervisor,
          })
        }
        const [tl, slas, olas, decisions] = await Promise.all([
          conversationService.listAgentTimeline(activeItem.id, companyId),
          CsmSlaInstance.query()
            .where('work_item_id', activeItem.id)
            .where('company_id', companyId)
            .orderBy('id', 'desc'),
          CsmOlaInstance.query()
            .where('work_item_id', activeItem.id)
            .where('company_id', companyId)
            .orderBy('id', 'desc'),
          CsmRoutingDecision.query()
            .where('work_item_id', activeItem.id)
            .where('company_id', companyId)
            .preload('selectedAgent')
            .preload('queue')
            .orderBy('id', 'desc')
            .limit(5),
        ])
        messages = tl
        slaInstances = slas
        olaInstances = olas
        routingDecisions = decisions
        if (activeItem.customerId) {
          entitlementValidation = await entitlementService.validateForCustomer(
            activeItem.customerId,
            companyId,
            { channel: activeItem.channel }
          )
        }
        allowedTransitions = CaseLifecycleService.getAllowedNext(
          (activeItem.lifecycleStatus || 'new') as CsmLifecycleStatus
        )
        mergeCandidates = queueItems.filter(
          (i) => i.id !== activeItem!.id && i.lifecycleStatus !== 'merged'
        )
      } catch {
        if (params.id) {
          session.flash('error', 'Destek kaydı bulunamadı veya bu şirkete ait değil.')
          return response.redirect('/helpdesk')
        }
      }
    }

    return view.render('helpdesk::workspace', {
      queueItems,
      activeItem,
      messages,
      stages,
      employees,
      queues,
      agents,
      slaInstances,
      olaInstances,
      routingDecisions,
      entitlementValidation,
      allowedTransitions,
      mergeCandidates,
      workItemType,
      searchQuery,
      priorities: HELPDESK_PRIORITY_DEFINITIONS,
      lifecycleMeta: CSM_LIFECYCLE_META,
    })
  }

  /**
   * 3. Create Form & Store Work Item (Case or Ticket)
   */
  async create(ctx: HttpContext) {
    const { view } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const [customers, slas, stages, parentCases, employees] = await Promise.all([
      Contact.query()
        .where('is_customer', true)
        .where((q) => q.where('company_id', companyId).orWhereNull('company_id'))
        .orderBy('name', 'asc'),
      HelpdeskSla.query().orderBy('id', 'asc'),
      HelpdeskStage.query().orderBy('sequence', 'asc'),
      HelpdeskTicket.query()
        .where('company_id', companyId)
        .whereNot('lifecycle_status', 'merged')
        .orderBy('id', 'desc')
        .limit(50),
      HrEmployee.query().where('status', 'active').orderBy('name', 'asc'),
    ])

    return view.render('helpdesk::form', {
      ticket: null,
      customers,
      slas,
      stages,
      parentCases,
      employees,
      priorities: HELPDESK_PRIORITY_DEFINITIONS,
    })
  }

  async store(ctx: HttpContext) {
    const { request, response, session } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const rawTags = String(request.input('tags', ''))
    const tags = rawTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)

    try {
      const created = await workItemService.create({
        companyId,
        workItemType: request.input('work_item_type') === 'case' ? 'case' : 'ticket',
        title: String(request.input('title', '')),
        description: request.input('description'),
        priority: request.input('priority'),
        customerId: request.input('customer_id') ? Number(request.input('customer_id')) : null,
        customerName: request.input('customer_name'),
        customerEmail: request.input('customer_email'),
        customerPhone: request.input('customer_phone'),
        assignedTo: request.input('assigned_to'),
        channel: String(request.input('channel', 'web')),
        category: request.input('category'),
        parentId: request.input('parent_id') ? Number(request.input('parent_id')) : null,
        caseType: (request.input('case_type') || 'incident') as CsmCaseType,
        isMajorCase: Boolean(request.input('is_major_case')),
        ticketType: (request.input('ticket_type') || 'question') as CsmTicketType,
        tags,
      })

      session.flash('success', `[${created.code}] kaydı oluşturuldu.`)
      return response.redirect(`/helpdesk/${created.id}`)
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Kayıt oluşturulamadı.')
      return response.redirect().back()
    }
  }

  /**
   * 4. Kanban Drag & Drop Stage Move (JSON + Form)
   */
  async moveStage(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const stageId = Number(request.input('stage_id') || request.input('stage'))
    try {
      const updated = await ticketOperationsService.moveStage(Number(params.id), companyId, stageId)
      if (request.accepts(['json', 'html']) === 'json') {
        return response.ok({ ok: true, id: updated.id, stageId: updated.stageId })
      }
      session.flash('success', 'Aşama güncellendi.')
      return response.redirect().back()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Aşama güncellenemedi.'
      if (request.accepts(['json', 'html']) === 'json') {
        return response.badRequest({ ok: false, error: msg })
      }
      session.flash('error', msg)
      return response.redirect().back()
    }
  }

  /**
   * 5. Case Lifecycle Transition
   */
  async transitionLifecycle(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const targetStatus = String(request.input('target_status', '')) as CsmLifecycleStatus
    try {
      await caseLifecycleService.transition(Number(params.id), companyId, targetStatus, {
        resolutionCode: request.input('resolution_code'),
        rootCause: request.input('root_cause'),
        resolutionNotes: request.input('resolution_notes'),
      })
      session.flash('success', 'Yaşam döngüsü durumu güncellendi.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Durum geçişi başarısız.')
    }
    return response.redirect(`/helpdesk/${params.id}`)
  }

  /**
   * 6. Post Message (Public Reply, Internal Note, Side Conversation + optional Attachment)
   */
  async postMessage(ctx: HttpContext) {
    const { params, request, response, session, auth } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const actor = this.getActor(auth)
    const rawVis = String(request.input('visibility', 'public'))
    const visibility: CsmMessageVisibility =
      rawVis === 'internal' || rawVis === 'side_conversation' ? rawVis : 'public'

    let attachmentName: string | null = null
    let attachmentPath: string | null = null
    let attachmentMime: string | null = null

    const file = request.file('attachment', { size: '5mb' })
    if (file && file.isValid) {
      const fileName = `${randomUUID()}.${file.extname || 'bin'}`
      await file.move(app.makePath('storage/uploads/helpdesk'), { name: fileName })
      attachmentName = file.clientName
      attachmentPath = `/uploads/helpdesk/${fileName}`
      attachmentMime = `${file.type || 'application'}/${file.subtype || 'octet-stream'}`
    }

    try {
      await conversationService.postMessage({
        companyId,
        workItemId: Number(params.id),
        visibility,
        senderType: 'agent',
        senderId: actor.id,
        senderName: actor.name,
        body: String(request.input('body', '')),
        recipientLabel: request.input('recipient_label'),
        attachmentName,
        attachmentPath,
        attachmentMime,
      })
      session.flash(
        'success',
        visibility === 'internal'
          ? 'İç not kaydedildi.'
          : visibility === 'side_conversation'
            ? 'Yan görüşme mesajı eklendi.'
            : 'Müşteri yanıtı gönderildi.'
      )
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Mesaj gönderilemedi.')
    }
    return response.redirect(`/helpdesk/${params.id}`)
  }

  /**
   * 6b. Authenticated, Company-Scoped Attachment Download
   */
  async downloadAttachment(ctx: HttpContext) {
    const { params, response } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const messageId = Number(params.messageId)
    if (!messageId) {
      return response.notFound({ error: 'Ek bulunamadı.' })
    }

    const msg = await conversationService.findAttachmentForAgent(messageId, companyId)
    if (!msg || !msg.attachmentPath) {
      return response.notFound({ error: 'Ek bulunamadı veya erişim yetkiniz yok.' })
    }

    const safeFileName = basename(msg.attachmentPath)
    const baseDir = resolve(app.makePath('storage/uploads/helpdesk'))
    const fullPath = resolve(baseDir, safeFileName)
    if (!fullPath.startsWith(baseDir)) {
      return response.forbidden({ error: 'Geçersiz dosya yolu.' })
    }

    return response.attachment(fullPath, msg.attachmentName || safeFileName)
  }

  /**
   * 7. Case Tasks CRUD
   */
  async storeTask(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    try {
      await caseTaskService.create(Number(params.id), companyId, {
        title: String(request.input('title', '')),
        description: request.input('description'),
        assignedTo: request.input('assigned_to'),
        department: request.input('department'),
        priority: request.input('priority'),
        dueDate: request.input('due_date'),
      })
      session.flash('success', 'Vaka alt görevi oluşturuldu.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Görev eklenemedi.')
    }
    return response.redirect(`/helpdesk/${params.id}`)
  }

  async updateTaskStatus(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const status = String(request.input('status', 'completed')) as CsmCaseTaskStatus
    try {
      const task = await caseTaskService.updateStatus(Number(params.taskId), companyId, status)
      session.flash('success', `Görev "${task.code}" güncellendi.`)
      return response.redirect(`/helpdesk/${task.workItemId}`)
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Görev güncellenemedi.')
      return response.redirect().back()
    }
  }

  async destroyTask(ctx: HttpContext) {
    const { params, response, session } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    try {
      const workItemId = await caseTaskService.destroy(Number(params.taskId), companyId)
      session.flash('success', 'Alt görev silindi.')
      return response.redirect(`/helpdesk/${workItemId}`)
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Görev silinemedi.')
      return response.redirect().back()
    }
  }

  /**
   * 8. Case Merge (Atomic Transaction)
   */
  async merge(ctx: HttpContext) {
    const { params, request, response, session, auth } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const actor = this.getActor(auth)
    const targetId = Number(request.input('target_id'))
    try {
      const res = await caseMergeService.merge(Number(params.id), targetId, companyId, actor.name)
      session.flash(
        'success',
        `[${res.source.code}] kaydı [${res.target.code}] ile birleştirildi (${res.movedMessages} mesaj, ${res.movedTasks} görev aktarıldı).`
      )
      return response.redirect(`/helpdesk/${res.target.id}`)
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Birleştirme başarısız.')
      return response.redirect(`/helpdesk/${params.id}`)
    }
  }

  /**
   * 9. Quick Properties & Followers
   */
  async updateProperties(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    try {
      await ticketOperationsService.updateQuickProperties(Number(params.id), companyId, {
        priority: request.input('priority'),
        assignedTo: request.input('assigned_to'),
        category: request.input('category'),
        tagsCsv: request.input('tags'),
      })
      session.flash('success', 'Kayıt özellikleri güncellendi.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Özellikler güncellenemedi.')
    }
    return response.redirect(`/helpdesk/${params.id}`)
  }

  async addFollower(ctx: HttpContext) {
    const { params, request, response, session } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    const name = String(request.input('follower_name', '')).trim()
    if (!name) {
      session.flash('error', 'Takipçi adı zorunludur.')
      return response.redirect(`/helpdesk/${params.id}`)
    }
    try {
      await ticketOperationsService.addFollower(Number(params.id), companyId, {
        name,
        email: request.input('follower_email'),
        type: request.input('follower_type') === 'customer' ? 'customer' : 'agent',
      })
      session.flash('success', 'Takipçi eklendi.')
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Takipçi eklenemedi.')
    }
    return response.redirect(`/helpdesk/${params.id}`)
  }

  async removeFollower(ctx: HttpContext) {
    const { params, response, session } = ctx
    const companyId = await this.resolveCompanyId(ctx)
    try {
      const workItemId = await ticketOperationsService.removeFollower(
        Number(params.followerId),
        companyId
      )
      session.flash('success', 'Takipçi kaldırıldı.')
      return response.redirect(`/helpdesk/${workItemId}`)
    } catch (err: unknown) {
      session.flash('error', err instanceof Error ? err.message : 'Takipçi kaldırılamadı.')
      return response.redirect().back()
    }
  }
}
