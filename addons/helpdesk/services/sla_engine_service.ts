import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import CsmSlaPolicy from '../models/csm_sla_policy.ts'
import CsmSlaInstance, { type CsmSlaMetricType } from '../models/csm_sla_instance.ts'
import CsmBusinessCalendar from '../models/csm_business_calendar.ts'
import businessCalendarService from './business_calendar_service.ts'
import csmEventService from './csm_event_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export class SlaEngineService {
  /**
   * Matches the most specific active SLA policy for a work item within the company.
   * Specificity: Customer > WorkItemType + Priority > Priority > Generic.
   */
  async matchPolicy(workItem: HelpdeskTicket): Promise<CsmSlaPolicy | null> {
    const policies = await CsmSlaPolicy.query()
      .where('company_id', workItem.companyId)
      .where('is_active', true)
      .preload('calendar')

    if (!policies.length) return null

    let best: CsmSlaPolicy | null = null
    let bestScore = -1

    for (const p of policies) {
      if (p.customerId && p.customerId !== workItem.customerId) continue
      if (p.workItemType && p.workItemType !== workItem.workItemType) continue
      if (p.priority && p.priority !== workItem.priority) continue

      let score = 0
      if (p.customerId) score += 8
      if (p.workItemType) score += 4
      if (p.priority) score += 2
      if (score > bestScore) {
        bestScore = score
        best = p
      }
    }

    return best
  }

  /**
   * Starts business-time SLA instances (first_response, resolution, assignment) for a work item.
   */
  async attachSlaToWorkItem(
    workItemId: number,
    companyId: number,
    startedAt: DateTime = DateTime.now()
  ): Promise<CsmSlaInstance[]> {
    const item = await HelpdeskTicket.query()
      .where('id', workItemId)
      .where('company_id', companyId)
      .firstOrFail()

    const policy = await this.matchPolicy(item)
    if (!policy) return []

    const calendarModel =
      policy.calendar || (await CsmBusinessCalendar.findOrFail(policy.calendarId))
    const calDef = businessCalendarService.toDefinition(calendarModel)

    const metrics: Array<{ type: CsmSlaMetricType; minutes: number }> = [
      { type: 'assignment', minutes: policy.assignmentMinutes },
      { type: 'first_response', minutes: policy.firstResponseMinutes },
      { type: 'resolution', minutes: policy.resolutionMinutes },
    ]

    const created: CsmSlaInstance[] = []
    await db.transaction(async (trx) => {
      for (const m of metrics) {
        if (!m.minutes || m.minutes <= 0) continue
        const targetAt = businessCalendarService.addBusinessMinutes(startedAt, m.minutes, calDef)
        const warnMins = Math.max(1, Math.round((m.minutes * policy.warningThresholdPct) / 100))
        const warningAt = businessCalendarService.addBusinessMinutes(startedAt, warnMins, calDef)

        const inst = await CsmSlaInstance.create(
          {
            companyId,
            workItemId: item.id,
            policyId: policy.id,
            calendarId: calendarModel.id,
            metricType: m.type,
            status: 'active',
            targetBusinessMinutes: m.minutes,
            startedAt,
            warningAt,
            targetAt,
            totalPausedSeconds: 0,
          },
          { client: trx }
        )
        created.push(inst)

        if (m.type === 'first_response') item.responseDeadline = targetAt
        if (m.type === 'resolution') item.resolveDeadline = targetAt
      }

      item.useTransaction(trx)
      await item.save()
    })

    return created
  }

  /**
   * Pauses all active SLA timers for a work item (e.g. when waiting on customer or on hold).
   */
  async pauseForWorkItem(
    workItemId: number,
    companyId: number,
    reason: string,
    now: DateTime = DateTime.now()
  ): Promise<number> {
    const instances = await CsmSlaInstance.query()
      .where('work_item_id', workItemId)
      .where('company_id', companyId)
      .whereIn('status', ['active', 'warning'])

    for (const inst of instances) {
      inst.status = 'paused'
      inst.pausedAt = now
      inst.pauseReason = reason
      await inst.save()
    }
    return instances.length
  }

  /**
   * Resumes paused SLA timers and shifts targetAt / warningAt forward by the exact paused business minutes.
   */
  async resumeForWorkItem(
    workItemId: number,
    companyId: number,
    now: DateTime = DateTime.now()
  ): Promise<number> {
    const instances = await CsmSlaInstance.query()
      .where('work_item_id', workItemId)
      .where('company_id', companyId)
      .where('status', 'paused')
      .preload('calendar')

    for (const inst of instances) {
      const pausedAt = inst.pausedAt || now
      const calDef = businessCalendarService.toDefinition(inst.calendar)
      const pausedBusinessMins = businessCalendarService.diffBusinessMinutes(pausedAt, now, calDef)
      const pausedWallSeconds = Math.max(0, Math.round(now.diff(pausedAt, 'seconds').seconds))

      inst.targetAt = businessCalendarService.addBusinessMinutes(
        inst.targetAt,
        pausedBusinessMins,
        calDef
      )
      inst.warningAt = businessCalendarService.addBusinessMinutes(
        inst.warningAt,
        pausedBusinessMins,
        calDef
      )
      inst.totalPausedSeconds = Number(inst.totalPausedSeconds || 0) + pausedWallSeconds
      inst.pausedAt = null
      inst.pauseReason = null
      inst.status = now >= inst.targetAt ? 'breached' : now >= inst.warningAt ? 'warning' : 'active'
      await inst.save()
    }

    return instances.length
  }

  async completeMetric(
    workItemId: number,
    companyId: number,
    metricType: CsmSlaMetricType,
    now: DateTime = DateTime.now()
  ): Promise<void> {
    const instances = await CsmSlaInstance.query()
      .where('work_item_id', workItemId)
      .where('company_id', companyId)
      .where('metric_type', metricType)
      .whereIn('status', ['active', 'warning', 'paused'])

    for (const inst of instances) {
      inst.completedAt = now
      inst.status = now > inst.targetAt ? 'breached' : 'met'
      if (inst.status === 'breached' && !inst.breachedAt) {
        inst.breachedAt = now
      }
      await inst.save()
    }
  }

  /**
   * Evaluates warning and breach thresholds across active SLA instances.
   * Uses atomic conditional updates + transactional outbox with deterministic eventId
   * so concurrent multi-instance schedulers NEVER emit duplicate warning/breach events.
   */
  async evaluateBreaches(
    companyId?: number,
    now: DateTime = DateTime.now()
  ): Promise<{ warnings: number; breaches: number; failed: number }> {
    let query = CsmSlaInstance.query().whereIn('status', ['active', 'warning'])
    if (companyId) query = query.where('company_id', companyId)

    const active = await query
    let warnings = 0
    let breaches = 0
    let failed = 0
    const nowSql = now.toSQL()

    for (const inst of active) {
      try {
        if (now >= inst.targetAt) {
          const claimed = await db.transaction(async (trx) => {
            const updated = await db
              .from('csm_sla_instances')
              .useTransaction(trx)
              .where('id', inst.id)
              .where('company_id', inst.companyId)
              .whereIn('status', ['active', 'warning'])
              .update({
                status: 'breached',
                breached_at: nowSql,
              })

            if (Number(updated || 0) === 0) return false

            await csmEventService.emit(
              'sla.breached',
              inst.workItemId,
              {
                slaInstanceId: inst.id,
                workItemId: inst.workItemId,
                metricType: inst.metricType,
                targetAt: inst.targetAt.toISO(),
              },
              {
                companyId: inst.companyId,
                trx,
                eventId: `sla-breach-${inst.companyId}-${inst.id}`,
              }
            )
            return true
          })

          if (claimed) {
            breaches++
            await audit.log({
              module: 'helpdesk',
              action: 'SLA İhlali (Breach)',
              entityType: 'csm_sla_instance',
              entityId: inst.id,
              summary: `WorkItem #${inst.workItemId} (${inst.metricType}) SLA hedefini aştı.`,
            })
          }
        } else if (inst.status === 'active' && now >= inst.warningAt) {
          const claimed = await db.transaction(async (trx) => {
            const updated = await db
              .from('csm_sla_instances')
              .useTransaction(trx)
              .where('id', inst.id)
              .where('company_id', inst.companyId)
              .where('status', 'active')
              .update({ status: 'warning' })

            if (Number(updated || 0) === 0) return false

            await csmEventService.emit(
              'sla.warning',
              inst.workItemId,
              {
                slaInstanceId: inst.id,
                workItemId: inst.workItemId,
                metricType: inst.metricType,
                warningAt: inst.warningAt.toISO(),
                targetAt: inst.targetAt.toISO(),
              },
              {
                companyId: inst.companyId,
                trx,
                eventId: `sla-warning-${inst.companyId}-${inst.id}`,
              }
            )
            return true
          })

          if (claimed) {
            warnings++
          }
        }
      } catch {
        failed++
      }
    }

    return { warnings, breaches, failed }
  }
}

export default new SlaEngineService()
