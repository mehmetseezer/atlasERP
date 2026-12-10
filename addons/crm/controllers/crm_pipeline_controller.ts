import type { HttpContext } from '@adonisjs/core/http'
import { DateTime } from 'luxon'
import CrmLead from '../models/crm_lead.ts'
import crmService from '../services/crm_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import {
  parsePagination,
  paginateQuery,
  type PaginationMeta,
} from '../../../app/core/utils/pagination.ts'
import { sendCsvExport, type ExportColumn } from '../../../app/core/utils/export.ts'
import { CRM_LEAD_SOURCES, CRM_PRIORITY_LEVELS } from '../constants.ts'

const OPPORTUNITY_CSV_COLUMNS: ExportColumn<CrmLead>[] = [
  { header: 'Kod', value: (l) => l.displayCode },
  { header: 'Fırsat Adı', value: (l) => l.name },
  { header: 'Müşteri', value: (l) => l.partnerName || l.contact?.name || '' },
  { header: 'Aşama', value: (l) => l.stageRecord?.name || l.stageMeta.label },
  { header: 'Beklenen Gelir (TRY)', value: (l) => Number(l.expectedRevenue) || 0 },
  { header: 'Olasılık (%)', value: (l) => Number(l.probability) || 0 },
  { header: 'Ağırlıklı Gelir (TRY)', value: (l) => l.weightedRevenue },
  { header: 'Başlangıç Tarihi', value: (l) => l.startDate || '' },
  { header: 'Hedef Kapanış', value: (l) => l.closingDate || '' },
  { header: 'Sorumlu', value: (l) => l.assignedTo || 'Atanmamış' },
  { header: 'Kaynak', value: (l) => l.sourceMeta.label },
  { header: 'Aşamada Bekleme (Gün)', value: (l) => l.daysInStage },
]

function buildArrayPaginationMeta(total: number, page: number, perPage: number): PaginationMeta {
  const lastPage = Math.max(1, Math.ceil(total / perPage))
  const safePage = Math.min(Math.max(1, page), lastPage)
  return {
    total,
    perPage,
    currentPage: safePage,
    lastPage,
    firstPage: 1,
    hasNextPage: safePage < lastPage,
    hasPrevPage: safePage > 1,
  }
}

export default class CrmPipelineController {
  /**
   * GET /crm — Microsoft Dynamics 365 Sales tarzı Kanban Satış Hunisi (Pagination + Excel/CSV Export)
   */
  async pipeline({ request, response, view }: HttpContext) {
    const ownerFilter = String(request.input('owner', 'all') || 'all').trim()
    const priorityFilter = String(request.input('priority', 'all') || 'all').trim()
    const sourceFilter = String(request.input('source', 'all') || 'all').trim()
    const teamFilter = String(request.input('team', 'all') || 'all').trim()
    const onlyOverdue = request.input('overdue') === '1'
    const { page, perPage } = parsePagination(request, 25)

    const [stats, stages, lostReasons, allLeads] = await Promise.all([
      crmService.calculatePipelineKPIs(),
      crmService.getActiveStages(),
      crmService.getActiveLostReasons(),
      CrmLead.query()
        .where('record_type', 'opportunity')
        .preload('contact')
        .preload('stageRecord')
        .preload('lostReasonRecord')
        .preload('team')
        .preload('activities', (q) => q.where('is_completed', false).orderBy('due_date', 'asc'))
        .orderBy('priority', 'desc')
        .orderBy('expected_revenue', 'desc')
        .orderBy('id', 'desc'),
    ])

    const ownerSet = new Set<string>()
    for (const l of allLeads) {
      if (l.assignedTo) ownerSet.add(l.assignedTo)
    }

    const filteredLeads = allLeads.filter((l) => {
      if (ownerFilter !== 'all' && (l.assignedTo || '') !== ownerFilter) return false
      if (priorityFilter !== 'all' && String(l.priority) !== priorityFilter) return false
      if (sourceFilter !== 'all' && (l.source || 'direct') !== sourceFilter) return false
      if (teamFilter !== 'all' && String(l.teamId || '') !== teamFilter) return false
      if (onlyOverdue && !l.isOverdueClosing) return false
      return true
    })

    if (request.input('export') === 'csv') {
      return sendCsvExport(response, 'crm_satis_hunisi', OPPORTUNITY_CSV_COLUMNS, filteredLeads)
    }

    const pagination = buildArrayPaginationMeta(filteredLeads.length, page, perPage)
    const offset = (pagination.currentPage - 1) * pagination.perPage
    const pagedLeads = filteredLeads.slice(offset, offset + pagination.perPage)

    const columns = stages.map((stage) => {
      const stageLeads = pagedLeads.filter((l) => l.stage === stage.slug)
      const totalRevenue = roundMoney(
        stageLeads.reduce((sum, l) => sum + (Number(l.expectedRevenue) || 0), 0)
      )
      const weightedRevenue = roundMoney(stageLeads.reduce((sum, l) => sum + l.weightedRevenue, 0))
      return {
        stage,
        leads: stageLeads,
        count: stageLeads.length,
        totalRevenue,
        weightedRevenue,
      }
    })

    return view.render('crm::pipeline', {
      columns,
      pagination,
      stats,
      stages,
      lostReasons,
      owners: Array.from(ownerSet).sort(),
      sources: Object.values(CRM_LEAD_SOURCES),
      priorities: Object.values(CRM_PRIORITY_LEVELS),
      filters: {
        owner: ownerFilter,
        priority: priorityFilter,
        source: sourceFilter,
        overdue: onlyOverdue,
      },
      activeView: 'kanban',
    })
  }

  /**
   * GET /crm/gantt — Built-in Fluent 2 CRM Fırsat Zaman Çizelgesi / Gantt (Pagination + Excel/CSV Export)
   */
  async gantt({ request, response, view }: HttpContext) {
    const scale = String(request.input('scale', 'month') || 'month')
    const groupBy = String(request.input('groupBy', 'stage') || 'stage')
    const stageSlug = String(request.input('stage', 'all') || 'all')
    const owner = String(request.input('owner', 'all') || 'all')
    const offset = Number.parseInt(String(request.input('offset', '0')), 10) || 0
    const { page, perPage } = parsePagination(request, 25)

    const [stats, stages, ganttData, ownerRows] = await Promise.all([
      crmService.calculatePipelineKPIs(),
      crmService.getActiveStages(),
      crmService.buildGanttTimeline({ scale, groupBy, stageSlug, owner, offset }),
      CrmLead.query()
        .where('record_type', 'opportunity')
        .select('assigned_to')
        .whereNotNull('assigned_to')
        .groupBy('assigned_to'),
    ])

    if (request.input('export') === 'csv') {
      const flatItems = ganttData.groups.flatMap((g) => g.items)
      return sendCsvExport(
        response,
        'crm_gantt_zaman_cizelgesi',
        [
          { header: 'Kod', value: (i) => i.code },
          { header: 'Fırsat Adı', value: (i) => i.name },
          { header: 'Müşteri', value: (i) => i.partnerName },
          { header: 'Aşama', value: (i) => i.stageName },
          { header: 'Sorumlu', value: (i) => i.assignedTo },
          { header: 'Beklenen Gelir (TRY)', value: (i) => i.expectedRevenue },
          { header: 'Olasılık (%)', value: (i) => i.probability },
          { header: 'Başlangıç', value: (i) => i.startDate },
          { header: 'Hedef Kapanış', value: (i) => i.endDate },
          { header: 'Gecikti mi?', value: (i) => i.isOverdue },
        ],
        flatItems
      )
    }

    const pagination = buildArrayPaginationMeta(ganttData.totalItems, page, perPage)
    const startIdx = (pagination.currentPage - 1) * pagination.perPage
    const endIdx = startIdx + pagination.perPage

    // Apply page window across grouped Gantt rows
    let cursor = 0
    const pagedGroups = ganttData.groups
      .map((grp) => {
        const nextItems = grp.items.filter(() => {
          const inWindow = cursor >= startIdx && cursor < endIdx
          cursor += 1
          return inWindow
        })
        return {
          ...grp,
          items: nextItems,
          count: nextItems.length,
          totalRevenue: roundMoney(nextItems.reduce((sum, i) => sum + i.expectedRevenue, 0)),
        }
      })
      .filter((grp) => grp.items.length > 0)

    const owners = ownerRows
      .map((r) => r.assignedTo)
      .filter((v): v is string => Boolean(v && v.trim()))
      .sort()

    return view.render('crm::gantt', {
      stats,
      stages,
      gantt: {
        ...ganttData,
        groups: pagedGroups,
      },
      pagination,
      owners,
      filters: { scale, groupBy, stage: stageSlug, owner, offset },
      activeView: 'gantt',
    })
  }

  /**
   * GET /crm/list — Built-in Fluent 2 DataGrid Fırsatlar Listesi (Pagination + Excel/CSV Export)
   */
  async list({ request, response, view }: HttpContext) {
    const stageFilter = String(request.input('stage', 'all') || 'all').trim()
    const paginationOpts = parsePagination(request, 25)

    let query = CrmLead.query()
      .where('record_type', 'opportunity')
      .preload('contact')
      .preload('salesOrder')
      .preload('stageRecord')
      .preload('lostReasonRecord')
      .preload('team')
      .orderBy('id', 'desc')

    if (stageFilter !== 'all') {
      query = query.where('stage', stageFilter)
    }

    if (request.input('export') === 'csv') {
      const exportRows = await query
      return sendCsvExport(response, 'crm_firsatlar_listesi', OPPORTUNITY_CSV_COLUMNS, exportRows)
    }

    const [paginated, stats, stages] = await Promise.all([
      paginateQuery(query, paginationOpts),
      crmService.calculatePipelineKPIs(),
      crmService.getActiveStages(),
    ])

    return view.render('crm::list', {
      leads: paginated.data,
      pagination: paginated.meta,
      stats,
      stages,
      stageFilter,
      activeView: 'list',
    })
  }

  /**
   * POST /crm/:id/stage — Kanban Sürükle-Bırak veya BPF Aşama Güncelleme
   */
  async updateStage({ params, request, response, session }: HttpContext) {
    const leadId = Number(params.id)
    const lead = Number.isInteger(leadId) && leadId > 0 ? await CrmLead.find(leadId) : null
    const wantsJson = request.header('accept')?.includes('application/json') || request.ajax()

    if (!lead) {
      if (wantsJson) return response.status(404).json({ error: 'Fırsat bulunamadı.' })
      session.flash('error', 'Fırsat bulunamadı.')
      return response.redirect('/crm')
    }

    const rawStage = String(request.input('stage', '')).trim()
    const targetStage = await crmService.resolveStage(rawStage)
    if (!targetStage) {
      if (wantsJson) return response.status(422).json({ error: 'Geçersiz aşama değeri.' })
      session.flash('error', 'Geçersiz aşama değeri.')
      return response.redirect().back()
    }

    const oldStage = lead.stage
    lead.stage = targetStage.slug
    lead.stageId = targetStage.id
    lead.probability = targetStage.defaultProbability
    if (oldStage !== targetStage.slug) {
      lead.stageEnteredAt = DateTime.now()
    }

    if (targetStage.isWon) {
      lead.wonAt = lead.wonAt || DateTime.now()
      lead.lostAt = null
      lead.lostReasonId = null
      lead.lostReason = null
      lead.lostNote = null
    } else if (targetStage.isLost) {
      lead.lostAt = DateTime.now()
      lead.wonAt = null
      const lostReasonId = Number(request.input('lost_reason_id')) || null
      const lostReason = String(request.input('lost_reason', '')).trim() || null
      const lostNote = String(request.input('lost_note', '')).trim() || null
      lead.lostReasonId = lostReasonId
      if (lostReason) lead.lostReason = lostReason
      if (lostNote !== null) lead.lostNote = lostNote
    } else {
      lead.wonAt = null
      lead.lostAt = null
    }

    await lead.save()

    await audit.log({
      module: 'crm',
      action: 'Aşama Değişti',
      summary: `${lead.name} aşaması ${oldStage} → ${targetStage.slug} olarak güncellendi`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    if (wantsJson) {
      const freshStats = await crmService.calculatePipelineKPIs()
      return response.json({
        success: true,
        leadId: lead.id,
        stage: lead.stage,
        stageId: lead.stageId,
        probability: lead.probability,
        weightedRevenue: lead.weightedRevenue,
        stats: freshStats,
      })
    }

    session.flash('success', `Fırsat aşaması "${targetStage.name}" olarak güncellendi.`)
    return response.redirect().back()
  }

  /**
   * POST /crm/:id/schedule — Gantt / Zaman Çizelgesi Tarih Aralığı Güncelleme
   */
  async updateSchedule({ params, request, response }: HttpContext) {
    const leadId = Number(params.id)
    const lead = Number.isInteger(leadId) && leadId > 0 ? await CrmLead.find(leadId) : null
    if (!lead) {
      return response.status(404).json({ error: 'Fırsat bulunamadı.' })
    }

    const startDate = String(request.input('start_date', '')).trim()
    const closingDate = String(request.input('closing_date', '')).trim()

    if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      lead.startDate = startDate
    }
    if (closingDate && /^\d{4}-\d{2}-\d{2}$/.test(closingDate)) {
      lead.closingDate = closingDate
    }
    await lead.save()

    await audit.log({
      module: 'crm',
      action: 'Güncellendi',
      summary: `${lead.name} takvim aralığı güncellendi (${lead.startDate} – ${lead.closingDate})`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    return response.json({
      success: true,
      leadId: lead.id,
      startDate: lead.startDate,
      closingDate: lead.closingDate,
    })
  }
}
