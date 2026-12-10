import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import CrmLead from '../models/crm_lead.ts'
import CrmStage from '../models/crm_stage.ts'
import CrmLostReason from '../models/crm_lost_reason.ts'
import CrmLeadLine from '../models/crm_lead_line.ts'
import CrmActivity from '../models/crm_activity.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import SalesOrderLine from '../../sales/models/sales_order_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import Contact from '../../contacts/models/contact.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import {
  getShortDayName,
  getShortMonthName,
  getIsoWeekNumber,
} from '../../../app/core/utils/locale_helper.ts'
import salesService from '../../sales/services/sales_service.ts'
import { type CrmActivityType, isCrmActivityType, getCrmLeadSourceMeta } from '../constants.ts'

export interface PipelineStats {
  totalExpectedRevenue: number
  weightedForecast: number
  totalWonRevenue: number
  activeCount: number
  wonCount: number
  lostCount: number
  winRate: number
  overdueActivitiesCount: number
  overdueDealsCount: number
  avgDealSize: number
}

export interface GanttColumn {
  key: string
  label: string
  subLabel: string
  isToday: boolean
  isWeekend: boolean
}

export interface GanttBarItem {
  id: number
  code: string
  name: string
  partnerName: string
  stageSlug: string
  stageName: string
  stageDotHex: string
  assignedTo: string
  ownerInitials: string
  expectedRevenue: number
  probability: number
  priority: number
  startDate: string
  endDate: string
  formattedStart: string
  formattedEnd: string
  isOverdue: boolean
  isClosed: boolean
  leftPercent: number
  widthPercent: number
  visible: boolean
}

export interface GanttGroup {
  key: string
  label: string
  dotHex: string
  totalRevenue: number
  count: number
  items: GanttBarItem[]
}

export interface GanttPayload {
  scale: 'week' | 'month' | 'quarter'
  groupBy: 'stage' | 'owner'
  rangeStartIso: string
  rangeEndIso: string
  rangeLabel: string
  todayPercent: number | null
  columns: GanttColumn[]
  groups: GanttGroup[]
  totalItems: number
  overdueCount: number
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getTime())
  next.setDate(next.getDate() + days)
  return next
}

function parseIsoOrFallback(iso: string | null | undefined, fallback: Date): Date {
  if (!iso) return fallback
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
  return Number.isNaN(d.getTime()) ? fallback : d
}

export class CrmService {
  /**
   * Aktif satış aşamalarını sırasıyla getirir (DB tabanlı dinamik pipeline).
   */
  async getActiveStages(): Promise<CrmStage[]> {
    return CrmStage.query().where('is_active', true).orderBy('sequence', 'asc').orderBy('id', 'asc')
  }

  /**
   * Aktif kayıp nedenlerini getirir.
   */
  async getActiveLostReasons(): Promise<CrmLostReason[]> {
    return CrmLostReason.query().where('is_active', true).orderBy('id', 'asc')
  }

  /**
   * Slug veya ID ile aşama çözümler.
   */
  async resolveStage(slugOrId: string | number | null | undefined): Promise<CrmStage | null> {
    if (slugOrId === null || slugOrId === undefined || slugOrId === '') return null
    if (typeof slugOrId === 'number' || /^\d+$/.test(String(slugOrId))) {
      const byId = await CrmStage.find(Number(slugOrId))
      if (byId) return byId
    }
    return CrmStage.findBy('slug', String(slugOrId).trim())
  }

  /**
   * Sıralı fırsat kodu üretir: OPP-2026-0001
   */
  async generateOpportunityCode(): Promise<string> {
    const year = new Date().getFullYear()
    const row = await CrmLead.query().max('id as maxId').first()
    const nextNum = Number(row?.$extras?.maxId ?? 0) + 1
    return `OPP-${year}-${String(nextNum).padStart(4, '0')}`
  }

  /**
   * Satış Hunisi KPI'ları (Optimize SQL Agregasyonu)
   */
  async calculatePipelineKPIs(): Promise<PipelineStats> {
    const today = toIsoDate(new Date())

    const result = await db.rawQuery(
      `
      SELECT
        COALESCE(SUM(CASE WHEN stage = 'won'  THEN expected_revenue ELSE 0 END), 0) AS won_revenue,
        COUNT(CASE WHEN stage = 'won'  THEN 1 END)                                    AS won_count,
        COUNT(CASE WHEN stage = 'lost' THEN 1 END)                                    AS lost_count,
        COALESCE(SUM(CASE WHEN stage NOT IN ('won','lost') THEN expected_revenue ELSE 0 END), 0) AS active_revenue,
        COALESCE(SUM(CASE WHEN stage NOT IN ('won','lost') THEN (expected_revenue * probability) / 100.0 ELSE 0 END), 0) AS weighted_revenue,
        COUNT(CASE WHEN stage NOT IN ('won','lost') THEN 1 END)                       AS active_count,
        COUNT(CASE WHEN stage NOT IN ('won','lost') AND closing_date IS NOT NULL AND closing_date < ? THEN 1 END) AS overdue_deals
      FROM crm_leads
    `,
      [today]
    )

    const row = Array.isArray(result) ? result[0] : result.rows?.[0]

    const wonCount = Number(row?.won_count ?? 0)
    const lostCount = Number(row?.lost_count ?? 0)
    const wonRevenue = Number(row?.won_revenue ?? 0)
    const activeCount = Number(row?.active_count ?? 0)
    const activeRevenue = Number(row?.active_revenue ?? 0)
    const weightedRevenue = Number(row?.weighted_revenue ?? 0)
    const overdueDealsCount = Number(row?.overdue_deals ?? 0)

    const totalResolved = wonCount + lostCount
    const winRate = totalResolved > 0 ? Math.round((wonCount / totalResolved) * 100) : 0
    const avgDealSize = activeCount > 0 ? roundMoney(activeRevenue / activeCount) : 0

    let overdueActivitiesCount = 0
    try {
      const overdueRow = await CrmActivity.query()
        .where('is_completed', false)
        .whereNotNull('due_date')
        .where('due_date', '<', today)
        .count('* as total')
      overdueActivitiesCount = Number(overdueRow[0]?.$extras?.total ?? 0)
    } catch {
      overdueActivitiesCount = 0
    }

    return {
      totalExpectedRevenue: roundMoney(activeRevenue),
      weightedForecast: roundMoney(weightedRevenue),
      totalWonRevenue: roundMoney(wonRevenue),
      activeCount,
      wonCount,
      lostCount,
      winRate,
      overdueActivitiesCount,
      overdueDealsCount,
      avgDealSize,
    }
  }

  /**
   * Fırsat satır kalemlerinden beklenen geliri yeniden hesaplar.
   */
  async recalculateLeadRevenueFromLines(leadId: number): Promise<number> {
    const lines = await CrmLeadLine.query().where('lead_id', leadId)
    const total = roundMoney(lines.reduce((acc, l) => acc + (Number(l.subtotal) || 0), 0))
    if (lines.length > 0) {
      await CrmLead.query().where('id', leadId).update({ expected_revenue: total })
    }
    return total
  }

  /**
   * Fırsattan Tek Tıkla Satış Siparişi Oluşturma (Atomik Transaction + Kalem Aktarımı)
   */
  async convertToSalesOrder(leadId: number): Promise<SalesOrder> {
    const lead = await CrmLead.query()
      .where('id', leadId)
      .preload('contact')
      .preload('lines')
      .first()
    if (!lead) {
      throw new Error('Fırsat kaydı bulunamadı.')
    }

    if (lead.salesOrderId) {
      const existing = await SalesOrder.find(lead.salesOrderId)
      if (existing) return existing
    }

    const today = toIsoDate(new Date())
    const revenue = roundMoney(Number(lead.expectedRevenue) || 0)

    const fallbackProduct = await ProductTemplate.query().where('can_be_sold', true).first()
    if (!fallbackProduct && (!lead.lines || lead.lines.length === 0)) {
      throw new Error('Satışa uygun hiçbir ürün bulunamadı. Lütfen önce bir ürün tanımlayın.')
    }

    let targetContactId = lead.contactId
    let contactToCreate: Contact | null = null
    if (!targetContactId) {
      const customerName = lead.partnerName || lead.name
      const existingContact = await Contact.findBy('name', customerName)
      if (existingContact) {
        targetContactId = existingContact.id
      } else {
        contactToCreate = new Contact()
        contactToCreate.name = customerName
        contactToCreate.email = lead.email || null
        contactToCreate.phone = lead.phone || null
        contactToCreate.isCustomer = true
        contactToCreate.isSupplier = false
      }
    }

    if (!targetContactId && !contactToCreate) {
      throw new Error('Fırsat için cari belirlenemedi.')
    }

    const wonStage = await this.resolveStage('won')
    let salesOrder: SalesOrder = new SalesOrder()
    let soRef = ''

    await db.transaction(async (trx) => {
      soRef = await salesService.generateOrderReference()

      if (contactToCreate) {
        contactToCreate.useTransaction(trx)
        await contactToCreate.save()
        targetContactId = contactToCreate.id
      }

      const finalContactId = targetContactId!
      const hasLines = lead.lines && lead.lines.length > 0

      let amountUntaxed = revenue
      if (hasLines) {
        amountUntaxed = roundMoney(
          lead.lines.reduce((sum, line) => sum + (Number(line.subtotal) || 0), 0)
        )
      }
      const taxRate = 20
      const amountTax = roundMoney((amountUntaxed * taxRate) / 100)
      const amountTotal = roundMoney(amountUntaxed + amountTax)

      salesOrder = new SalesOrder()
      salesOrder.useTransaction(trx)
      salesOrder.name = soRef
      salesOrder.contactId = finalContactId
      salesOrder.status = 'draft'
      salesOrder.orderDate = today
      salesOrder.amountUntaxed = amountUntaxed
      salesOrder.amountTax = amountTax
      salesOrder.amountTotal = amountTotal
      salesOrder.notes = `CRM Fırsatından dönüştürüldü (${lead.displayCode}): ${lead.name}`
      await salesOrder.save()

      if (hasLines) {
        for (const item of lead.lines) {
          const line = new SalesOrderLine()
          line.useTransaction(trx)
          line.orderId = salesOrder.id
          line.productId = item.productId || fallbackProduct?.id || 1
          line.name = item.description
          line.quantity = Number(item.quantity) || 1
          line.unitPrice = roundMoney(Number(item.unitPrice) || 0)
          line.taxRate = taxRate
          line.subtotal = roundMoney(Number(item.subtotal) || 0)
          await line.save()
        }
      } else if (fallbackProduct) {
        const line = new SalesOrderLine()
        line.useTransaction(trx)
        line.orderId = salesOrder.id
        line.productId = fallbackProduct.id
        line.name = `${lead.name} (CRM Fırsat Teklifi)`
        line.quantity = 1
        line.unitPrice = amountUntaxed
        line.taxRate = taxRate
        line.subtotal = amountUntaxed
        await line.save()
      }

      lead.useTransaction(trx)
      lead.contactId = finalContactId
      lead.stage = 'won'
      if (wonStage) lead.stageId = wonStage.id
      lead.probability = 100
      lead.salesOrderId = salesOrder.id
      lead.wonAt = lead.wonAt || DateTime.now()
      await lead.save()
    })

    await audit.log({
      module: 'crm',
      action: 'Siparişe Dönüştürüldü',
      summary: `${lead.name} fırsatı ${soRef} Satış Siparişine dönüştürüldü`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    return salesOrder
  }

  /**
   * Satış Tahmini, Kota ve Aşama Bazlı Analitik
   */
  async calculateForecastAnalytics(monthlyQuota = 500000): Promise<{
    rawPipeline: number
    nominalRevenue: number
    weightedForecast: number
    wonRevenue: number
    monthlyQuota: number
    quotaAchievementPct: number
    quotaRealizationRate: number
    byStage: Array<{
      stage: string
      label: string
      dotHex: string
      count: number
      raw: number
      weighted: number
    }>
    stageBreakdown: Array<{
      stage: string
      label: string
      dotHex: string
      count: number
      raw: number
      weighted: number
    }>
    monthlyTimeline: Array<{ month: string; raw: number; weighted: number; count: number }>
  }> {
    const [stages, leads] = await Promise.all([
      this.getActiveStages(),
      CrmLead.query().whereNot('stage', 'lost'),
    ])

    let rawPipeline = 0
    let weightedForecast = 0
    let wonRevenue = 0

    const stageMap = new Map<
      string,
      { label: string; dotHex: string; count: number; raw: number; weighted: number }
    >()
    for (const s of stages) {
      if (!s.isLost) {
        stageMap.set(s.slug, {
          label: s.name,
          dotHex: s.dotHex,
          count: 0,
          raw: 0,
          weighted: 0,
        })
      }
    }

    const monthMap = new Map<string, { raw: number; weighted: number; count: number }>()

    for (const lead of leads) {
      const rev = Number(lead.expectedRevenue) || 0
      const prob = Number(lead.probability) || 0
      const weighted = roundMoney((rev * prob) / 100)

      if (lead.stage === 'won') {
        wonRevenue = roundMoney(wonRevenue + rev)
      } else {
        rawPipeline = roundMoney(rawPipeline + rev)
        weightedForecast = roundMoney(weightedForecast + weighted)
      }

      const st = stageMap.get(lead.stage)
      if (st) {
        st.count += 1
        st.raw = roundMoney(st.raw + rev)
        st.weighted = roundMoney(st.weighted + weighted)
      }

      const monthKey = lead.closingDate
        ? lead.closingDate.substring(0, 7)
        : new Date().toISOString().substring(0, 7)
      const mt = monthMap.get(monthKey) || { raw: 0, weighted: 0, count: 0 }
      mt.raw = roundMoney(mt.raw + rev)
      mt.weighted = roundMoney(mt.weighted + weighted)
      mt.count += 1
      monthMap.set(monthKey, mt)
    }

    const totalProjected = roundMoney(wonRevenue + weightedForecast)
    const quotaAchievementPct =
      monthlyQuota > 0 ? Math.min(200, Math.round((totalProjected / monthlyQuota) * 100)) : 0

    const byStage = Array.from(stageMap.entries()).map(([stage, v]) => ({ stage, ...v }))

    return {
      rawPipeline,
      nominalRevenue: rawPipeline,
      weightedForecast,
      wonRevenue,
      monthlyQuota,
      quotaAchievementPct,
      quotaRealizationRate: quotaAchievementPct,
      byStage,
      stageBreakdown: byStage,
      monthlyTimeline: Array.from(monthMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, v]) => ({ month, ...v })),
    }
  }

  /**
   * Kaynak Bazlı Dönüşüm Analitiği
   */
  async getSourceAnalytics(): Promise<
    Array<{
      source: string
      label: string
      icon: string
      count: number
      wonCount: number
      revenue: number
      winRate: number
    }>
  > {
    const leads = await CrmLead.query()
    const map = new Map<
      string,
      { label: string; icon: string; count: number; wonCount: number; revenue: number }
    >()

    for (const lead of leads) {
      const meta = getCrmLeadSourceMeta(lead.source)
      const cur = map.get(meta.code) || {
        label: meta.label,
        icon: meta.icon,
        count: 0,
        wonCount: 0,
        revenue: 0,
      }
      cur.count += 1
      if (lead.stage === 'won') cur.wonCount += 1
      cur.revenue = roundMoney(cur.revenue + (Number(lead.expectedRevenue) || 0))
      map.set(meta.code, cur)
    }

    return Array.from(map.entries())
      .map(([source, v]) => ({
        source,
        ...v,
        winRate: v.count > 0 ? Math.round((v.wonCount / v.count) * 100) : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue)
  }

  /**
   * Kayıp Nedenleri Analitiği
   */
  async getLostReasonAnalytics(): Promise<
    Array<{ reason: string; count: number; lostRevenue: number; sharePct: number }>
  > {
    const lostLeads = await CrmLead.query().where('stage', 'lost').preload('lostReasonRecord')

    const totalLost = lostLeads.length
    const map = new Map<string, { count: number; lostRevenue: number }>()

    for (const lead of lostLeads) {
      const label = lead.lostReasonLabel || 'Belirtilmemiş'
      const cur = map.get(label) || { count: 0, lostRevenue: 0 }
      cur.count += 1
      cur.lostRevenue = roundMoney(cur.lostRevenue + (Number(lead.expectedRevenue) || 0))
      map.set(label, cur)
    }

    return Array.from(map.entries())
      .map(([reason, v]) => ({
        reason,
        ...v,
        sharePct: totalLost > 0 ? Math.round((v.count / totalLost) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count)
  }

  /**
   * CRM Fırsat Gantt / Zaman Çizelgesi Verisi (Hafta / Ay / Çeyrek Ölçekli)
   */
  async buildGanttTimeline(options: {
    scale?: string
    groupBy?: string
    stageSlug?: string
    owner?: string
    offset?: number
  }): Promise<GanttPayload> {
    const scale: 'week' | 'month' | 'quarter' =
      options.scale === 'week' || options.scale === 'quarter' ? options.scale : 'month'
    const groupBy: 'stage' | 'owner' = options.groupBy === 'owner' ? 'owner' : 'stage'
    const offset = Number.isFinite(options.offset) ? Number(options.offset) : 0

    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const todayIso = toIsoDate(today)

    // Determine timeline window based on scale & offset
    let rangeStart: Date
    let rangeEnd: Date
    const columns: GanttColumn[] = []

    if (scale === 'week') {
      // 21-day window starting Monday of (current week + offset)
      const dayOfWeek = (today.getDay() + 6) % 7
      const monday = addDays(today, -dayOfWeek + offset * 7)
      rangeStart = monday
      rangeEnd = addDays(monday, 20)
      for (let i = 0; i < 21; i++) {
        const d = addDays(rangeStart, i)
        const iso = toIsoDate(d)
        const dow = d.getDay()
        columns.push({
          key: iso,
          label: String(d.getDate()),
          subLabel: `${getShortDayName(d)} · ${getShortMonthName(d)}`,
          isToday: iso === todayIso,
          isWeekend: dow === 0 || dow === 6,
        })
      }
    } else if (scale === 'quarter') {
      // 6 months window (2 quarters)
      const startMonth = new Date(today.getFullYear(), today.getMonth() - 1 + offset * 3, 1)
      rangeStart = startMonth
      rangeEnd = new Date(startMonth.getFullYear(), startMonth.getMonth() + 6, 0)
      for (let i = 0; i < 6; i++) {
        const mStart = new Date(startMonth.getFullYear(), startMonth.getMonth() + i, 1)
        const isCurrentMonth =
          mStart.getFullYear() === today.getFullYear() && mStart.getMonth() === today.getMonth()
        columns.push({
          key: `${mStart.getFullYear()}-${String(mStart.getMonth() + 1).padStart(2, '0')}`,
          label: getShortMonthName(mStart),
          subLabel: String(mStart.getFullYear()),
          isToday: isCurrentMonth,
          isWeekend: false,
        })
      }
    } else {
      // Default 'month' scale: 12 ISO weeks (~3 months) centered around today
      const dayOfWeek = (today.getDay() + 6) % 7
      const baseMonday = addDays(today, -dayOfWeek - 14 + offset * 28)
      rangeStart = baseMonday
      rangeEnd = addDays(baseMonday, 12 * 7 - 1)
      for (let w = 0; w < 12; w++) {
        const wStart = addDays(rangeStart, w * 7)
        const wEnd = addDays(wStart, 6)
        const containsToday = today >= wStart && today <= wEnd
        columns.push({
          key: `W${getIsoWeekNumber(wStart)}-${wStart.getFullYear()}`,
          label: `H${getIsoWeekNumber(wStart)}`,
          subLabel: `${wStart.getDate()} ${getShortMonthName(wStart)}`,
          isToday: containsToday,
          isWeekend: false,
        })
      }
    }

    const totalMs = Math.max(1, rangeEnd.getTime() - rangeStart.getTime() + 86400000)
    const todayPercent =
      today >= rangeStart && today <= rangeEnd
        ? Number((((today.getTime() - rangeStart.getTime()) / totalMs) * 100).toFixed(2))
        : null

    const [stages, rawLeads] = await Promise.all([
      this.getActiveStages(),
      CrmLead.query()
        .preload('contact')
        .preload('stageRecord')
        .orderBy('closing_date', 'asc')
        .orderBy('id', 'desc'),
    ])

    const stageBySlug = new Map<string, CrmStage>()
    for (const s of stages) stageBySlug.set(s.slug, s)

    const filteredLeads = rawLeads.filter((l) => {
      if (options.stageSlug && options.stageSlug !== 'all' && l.stage !== options.stageSlug) {
        return false
      }
      if (
        options.owner &&
        options.owner !== 'all' &&
        (l.assignedTo || 'Atanmamış') !== options.owner
      ) {
        return false
      }
      return true
    })

    const groupMap = new Map<string, GanttGroup>()
    if (groupBy === 'stage') {
      for (const s of stages) {
        if (options.stageSlug && options.stageSlug !== 'all' && s.slug !== options.stageSlug) {
          continue
        }
        groupMap.set(s.slug, {
          key: s.slug,
          label: s.name,
          dotHex: s.dotHex,
          totalRevenue: 0,
          count: 0,
          items: [],
        })
      }
    }

    let overdueCount = 0

    for (const lead of filteredLeads) {
      const stageRec = lead.stageRecord || stageBySlug.get(lead.stage)
      const stageName = stageRec?.name || lead.stageMeta.label
      const stageDotHex = stageRec?.dotHex || '#0f6cbd'

      const fallbackStart = lead.createdAt ? lead.createdAt.toJSDate() : addDays(today, -7)
      const startDt = parseIsoOrFallback(lead.startDate, fallbackStart)
      startDt.setHours(0, 0, 0, 0)

      const defaultEnd = addDays(startDt, 21)
      let endDt = parseIsoOrFallback(lead.closingDate, defaultEnd)
      endDt.setHours(0, 0, 0, 0)
      if (endDt < startDt) endDt = addDays(startDt, 7)

      const startIso = toIsoDate(startDt)
      const endIso = toIsoDate(endDt)
      const isOverdue = !lead.isClosed && endIso < todayIso
      if (isOverdue) overdueCount += 1

      const clampedStart = Math.max(startDt.getTime(), rangeStart.getTime())
      const clampedEnd = Math.min(endDt.getTime() + 86400000, rangeEnd.getTime() + 86400000)
      const visible = clampedEnd > clampedStart

      const leftPercent = visible
        ? Number((((clampedStart - rangeStart.getTime()) / totalMs) * 100).toFixed(2))
        : 0
      const widthPercent = visible
        ? Math.max(4, Number((((clampedEnd - clampedStart) / totalMs) * 100).toFixed(2)))
        : 0

      const barItem: GanttBarItem = {
        id: lead.id,
        code: lead.displayCode,
        name: lead.name,
        partnerName: lead.partnerName || lead.contact?.name || 'Müşteri belirtilmedi',
        stageSlug: lead.stage,
        stageName,
        stageDotHex,
        assignedTo: lead.assignedTo || 'Atanmamış',
        ownerInitials: lead.ownerInitials,
        expectedRevenue: Number(lead.expectedRevenue) || 0,
        probability: Number(lead.probability) || 0,
        priority: Number(lead.priority) || 1,
        startDate: startIso,
        endDate: endIso,
        formattedStart: `${startDt.getDate()} ${getShortMonthName(startDt)}`,
        formattedEnd: `${endDt.getDate()} ${getShortMonthName(endDt)}`,
        isOverdue,
        isClosed: lead.isClosed,
        leftPercent,
        widthPercent,
        visible,
      }

      const gKey = groupBy === 'owner' ? barItem.assignedTo : lead.stage
      if (!groupMap.has(gKey)) {
        groupMap.set(gKey, {
          key: gKey,
          label: groupBy === 'owner' ? barItem.assignedTo : stageName,
          dotHex: groupBy === 'owner' ? '#0f6cbd' : stageDotHex,
          totalRevenue: 0,
          count: 0,
          items: [],
        })
      }

      const grp = groupMap.get(gKey)!
      grp.items.push(barItem)
      grp.count += 1
      grp.totalRevenue = roundMoney(grp.totalRevenue + barItem.expectedRevenue)
    }

    const rangeLabel = `${rangeStart.getDate()} ${getShortMonthName(rangeStart)} ${rangeStart.getFullYear()} – ${rangeEnd.getDate()} ${getShortMonthName(rangeEnd)} ${rangeEnd.getFullYear()}`

    return {
      scale,
      groupBy,
      rangeStartIso: toIsoDate(rangeStart),
      rangeEndIso: toIsoDate(rangeEnd),
      rangeLabel,
      todayPercent,
      columns,
      groups: Array.from(groupMap.values()),
      totalItems: filteredLeads.length,
      overdueCount,
    }
  }

  /**
   * Akıllı Otomatik Lead Atama (En Düşük İş Yükü / Round-Robin)
   */
  async autoAssignLead(
    leadId: number,
    salesTeam: Array<{ id: number; name: string }>
  ): Promise<{ lead: CrmLead; assignedUserId: number; assignedUserName: string }> {
    const lead = await CrmLead.find(leadId)
    if (!lead) throw new Error('Lead bulunamadı.')
    if (salesTeam.length === 0) throw new Error('Satış ekibinde atanacak kullanıcı yok.')

    const activeLeads = await CrmLead.query()
      .whereNotIn('stage', ['won', 'lost'])
      .whereNotNull('user_id')

    const loadMap = new Map<number, number>()
    for (const member of salesTeam) {
      loadMap.set(member.id, 0)
    }
    for (const al of activeLeads) {
      if (al.userId && loadMap.has(al.userId)) {
        loadMap.set(al.userId, (loadMap.get(al.userId) || 0) + 1)
      }
    }

    let minLoad = Infinity
    let selectedMember = salesTeam[0]
    for (const member of salesTeam) {
      const currentLoad = loadMap.get(member.id) || 0
      if (currentLoad < minLoad) {
        minLoad = currentLoad
        selectedMember = member
      }
    }

    lead.userId = selectedMember.id
    lead.assignedTo = selectedMember.name
    await lead.save()

    await audit.log({
      module: 'crm',
      action: 'Otomatik Atandı',
      summary: `${lead.name} fırsatı ${selectedMember.name} temsilcisine atandı`,
      entityType: 'crm_lead',
      entityId: lead.id,
    })

    return {
      lead,
      assignedUserId: selectedMember.id,
      assignedUserName: selectedMember.name,
    }
  }

  async getActivitiesForLead(leadId: number): Promise<CrmActivity[]> {
    return CrmActivity.query()
      .where('lead_id', leadId)
      .orderBy('is_completed', 'asc')
      .orderBy('due_date', 'asc')
      .orderBy('id', 'desc')
  }

  async addActivity(
    leadId: number,
    payload: {
      type?: string
      title: string
      description?: string | null
      dueDate?: string | null
      userId?: number | null
      createdByName?: string | null
    }
  ): Promise<CrmActivity> {
    const type: CrmActivityType = isCrmActivityType(payload.type) ? payload.type : 'note'

    const activity = await CrmActivity.create({
      leadId,
      type,
      title: payload.title.trim(),
      description: payload.description?.trim() || null,
      dueDate: payload.dueDate?.trim() || null,
      isCompleted: false,
      userId: payload.userId || null,
      createdByName: payload.createdByName || null,
    })

    if (activity.dueDate) {
      await CrmLead.query().where('id', leadId).update({ next_action_at: activity.dueDate })
    }

    await audit.log({
      module: 'crm',
      action: 'Aktivite Eklendi',
      summary: `Fırsat #${leadId} için yeni aktivite: ${activity.title}`,
      entityType: 'crm_lead',
      entityId: leadId,
    })

    return activity
  }

  async toggleActivity(activityId: number): Promise<CrmActivity | null> {
    const activity = await CrmActivity.find(activityId)
    if (!activity) return null
    activity.isCompleted = !activity.isCompleted
    activity.completedAt = activity.isCompleted ? DateTime.now() : null
    await activity.save()
    return activity
  }

  async deleteActivity(activityId: number): Promise<boolean> {
    const activity = await CrmActivity.find(activityId)
    if (!activity) return false
    await activity.delete()
    return true
  }
}

const crmService = new CrmService()
export default crmService
