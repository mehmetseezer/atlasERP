import db from '@adonisjs/lucid/services/db'
import HelpdeskTicket, {
  type CsmLifecycleStatus,
  type CsmWorkItemType,
} from '../models/helpdesk_ticket.ts'
import type HelpdeskStage from '../models/helpdesk_stage.ts'
import CsmCaseProfile, { type CsmCaseType } from '../models/csm_case_profile.ts'
import CsmTicketProfile, { type CsmTicketType } from '../models/csm_ticket_profile.ts'
import Contact from '../../contacts/models/contact.ts'
import helpdeskService from './helpdesk_service.ts'
import slaEngineService from './sla_engine_service.ts'
import entitlementService from './entitlement_service.ts'
import csmEventService from './csm_event_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import {
  isHelpdeskPriority,
  HELPDESK_DEFAULT_ASSIGNEE,
  type HelpdeskPriority,
} from '../constants.ts'
import { applySearch } from '../../../app/utils/query_helper.ts'

export interface WorkItemListFilters {
  companyId: number
  workItemType?: CsmWorkItemType | 'all'
  lifecycleStatus?: CsmLifecycleStatus | 'all'
  stageId?: number
  priority?: HelpdeskPriority
  search?: string
  page?: number
  perPage?: number
}

export interface CreateWorkItemPayload {
  companyId: number
  workItemType: CsmWorkItemType
  title: string
  description?: string | null
  priority?: string
  customerId?: number | null
  customerName?: string | null
  customerEmail?: string | null
  customerPhone?: string | null
  assignedTo?: string | null
  channel?: string
  category?: string | null
  parentId?: number | null
  // Case-specific
  caseType?: CsmCaseType
  isMajorCase?: boolean
  // Ticket-specific
  ticketType?: CsmTicketType
  tags?: string[]
}

export class WorkItemService {
  async list(filters: WorkItemListFilters) {
    let query = HelpdeskTicket.query()
      .where('company_id', filters.companyId)
      .preload('stage')
      .preload('sla')
      .preload('customer')
      .preload('caseProfile')
      .preload('ticketProfile')
      .orderBy('created_at', 'desc')

    if (filters.workItemType && filters.workItemType !== 'all') {
      query = query.where('work_item_type', filters.workItemType)
    }
    if (filters.lifecycleStatus && filters.lifecycleStatus !== 'all') {
      query = query.where('lifecycle_status', filters.lifecycleStatus)
    }
    if (filters.stageId) {
      query = query.where('stage_id', filters.stageId)
    }
    if (filters.priority) {
      query = query.where('priority', filters.priority)
    }
    if (filters.search && filters.search.trim()) {
      query = applySearch(query, filters.search.trim(), ['title', 'code', 'customerName'])
    }

    const page = Math.max(1, Number(filters.page || 1))
    const perPage = Math.min(100, Math.max(10, Number(filters.perPage || 25)))
    return query.paginate(page, perPage)
  }

  async findScopedOrFail(id: number, companyId: number) {
    return HelpdeskTicket.query()
      .where('id', id)
      .where('company_id', companyId)
      .preload('stage')
      .preload('sla')
      .preload('customer')
      .preload('queue')
      .preload('assignedAgent')
      .preload('entitlement')
      .preload('parent')
      .preload('children', (q) => q.preload('stage').orderBy('id', 'desc'))
      .preload('caseProfile')
      .preload('ticketProfile')
      .preload('tasks', (q) => q.orderBy('id', 'desc'))
      .preload('followers', (q) => q.orderBy('id', 'asc'))
      .firstOrFail()
  }

  async create(payload: CreateWorkItemPayload): Promise<HelpdeskTicket> {
    const title = payload.title.trim()
    if (!title) {
      throw new Error('Talep / Vaka başlığı zorunludur.')
    }

    const priority: HelpdeskPriority = isHelpdeskPriority(payload.priority)
      ? payload.priority
      : 'medium'
    const workItemType: CsmWorkItemType = payload.workItemType === 'case' ? 'case' : 'ticket'

    let customerName = payload.customerName?.trim() || null
    let customerEmail = payload.customerEmail?.trim() || null
    let customerPhone = payload.customerPhone?.trim() || null

    if (payload.customerId) {
      const contact = await Contact.find(payload.customerId)
      if (contact) {
        customerName = contact.name
        customerEmail = contact.email
        customerPhone = contact.phone
      }
    }

    if (payload.parentId) {
      const parent = await HelpdeskTicket.query()
        .where('id', payload.parentId)
        .where('company_id', payload.companyId)
        .first()
      if (!parent) {
        throw new Error('Seçilen üst vaka bulunamadı veya farklı şirkete ait.')
      }
    }

    const defaultStage = await helpdeskService.getDefaultStage()
    const { sla, responseDeadline, resolveDeadline } =
      await helpdeskService.calculateSlaDeadlines(priority)

    const workItem = await db.transaction(async (trx) => {
      const prefix = workItemType === 'case' ? 'CS' : 'TCK'
      const code = await generateSequence(HelpdeskTicket, {
        prefix,
        year: new Date().getFullYear(),
        padding: 4,
        column: 'code',
        client: trx,
      })

      const item = await HelpdeskTicket.create(
        {
          companyId: payload.companyId,
          workItemType,
          lifecycleStatus: 'new',
          channel: payload.channel || 'web',
          parentId: payload.parentId || null,
          category: payload.category?.trim() || null,
          reopenCount: 0,
          code,
          title,
          description: payload.description?.trim() || null,
          customerId: payload.customerId || null,
          customerName,
          customerEmail,
          customerPhone,
          assignedTo: payload.assignedTo?.trim() || HELPDESK_DEFAULT_ASSIGNEE,
          stageId: defaultStage.id,
          slaId: sla?.id || null,
          priority,
          responseDeadline,
          resolveDeadline,
        },
        { client: trx }
      )

      if (workItemType === 'case') {
        await CsmCaseProfile.create(
          {
            companyId: payload.companyId,
            workItemId: item.id,
            caseType: payload.caseType || 'incident',
            isMajorCase: Boolean(payload.isMajorCase),
            escalationLevel: 1,
            bpfStage: 'identify',
            billableMinutes: 0,
          },
          { client: trx }
        )
      } else {
        await CsmTicketProfile.create(
          {
            companyId: payload.companyId,
            workItemId: item.id,
            ticketType: payload.ticketType || 'question',
            tagsJson: JSON.stringify(payload.tags || []),
            ccEmailsJson: '[]',
            customFieldsJson: '{}',
            viaChannel: payload.channel || 'web',
          },
          { client: trx }
        )
      }

      return item
    })

    await csmEventService.emit(
      'work_item.created',
      workItem.id,
      {
        workItemId: workItem.id,
        code: workItem.code,
        workItemType: workItem.workItemType,
        priority: workItem.priority,
        channel: workItem.channel,
        customerId: workItem.customerId,
      },
      { companyId: payload.companyId }
    )

    // Attach Phase 2 Business-Time SLA if a policy exists for this company
    await slaEngineService.attachSlaToWorkItem(workItem.id, payload.companyId)

    // Validate & link active Customer Entitlement if customer is set (non-blocking)
    if (workItem.customerId) {
      const validation = await entitlementService.validateForCustomer(
        workItem.customerId,
        payload.companyId,
        { channel: workItem.channel }
      )
      if (validation.valid && validation.entitlement) {
        workItem.entitlementId = validation.entitlement.id
        await workItem.save()
      }
    }

    await audit.log({
      module: 'helpdesk',
      action: workItemType === 'case' ? 'Vaka Oluşturuldu' : 'Bilet Oluşturuldu',
      entityType: 'helpdesk_ticket',
      entityId: workItem.id,
      summary: `[${workItem.code}] ${workItem.title}`,
    })

    return workItem
  }

  async buildKanbanColumns(companyId: number, stages: HelpdeskStage[], items: HelpdeskTicket[]) {
    const initialsOf = (name?: string | null) => {
      if (!name) return '?'
      const parts = name.trim().split(/\s+/).filter(Boolean)
      return parts.length === 1
        ? parts[0].slice(0, 2).toUpperCase()
        : (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    }

    return stages.map((stage) => {
      const stageItems = items.filter(
        (i) => i.companyId === companyId && i.stageId === stage.id && i.lifecycleStatus !== 'merged'
      )
      return {
        id: String(stage.id),
        title: stage.name,
        dotHex: stage.color && stage.color.startsWith('#') ? stage.color : '#0f6cbd',
        addHref: '/helpdesk/create',
        totalLabel: `${stageItems.length} kayıt`,
        isCurrency: false,
        metaLabel: stage.isCloseStage ? 'Kapanış' : 'Aktif',
        items: stageItems.map((t) => ({
          id: t.id,
          code: t.code,
          title: t.title,
          href: `/helpdesk/${t.id}`,
          subtitle: t.customer ? t.customer.name : t.customerName || 'Müşteri belirtilmedi',
          subtitleIcon: t.workItemType === 'case' ? 'ti ti-briefcase' : 'ti ti-ticket',
          badgeText: t.priorityMeta.label,
          badgeColor:
            t.priority === 'urgent' ? 'danger' : t.priority === 'high' ? 'warning' : 'brand',
          badgeIcon: t.priorityMeta.icon,
          ownerName: t.assignedTo || 'Atanmamış',
          initials: initialsOf(t.assignedTo),
          dateLabel: t.resolveDeadline ? t.resolveDeadline.toFormat('dd.MM HH:mm') : 'SLA yok',
          isOverdue: Boolean(
            t.resolveDeadline && !t.isClosed && t.resolveDeadline.toMillis() < Date.now()
          ),
          footerMeta: t.workItemType === 'case' ? 'Vaka' : 'Bilet',
        })),
      }
    })
  }
}

export default new WorkItemService()
