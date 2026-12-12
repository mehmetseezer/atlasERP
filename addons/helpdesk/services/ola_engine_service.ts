import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import CsmOlaPolicy from '../models/csm_ola_policy.ts'
import CsmOlaInstance from '../models/csm_ola_instance.ts'
import CsmBusinessCalendar from '../models/csm_business_calendar.ts'
import businessCalendarService from './business_calendar_service.ts'
import csmEventService from './csm_event_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export class OlaEngineService {
  /**
   * Starts an internal Operational Level Agreement (OLA) for a queue/department handoff.
   * Strictly separated from customer-facing SLA policies.
   */
  async startForDepartment(
    workItemId: number,
    companyId: number,
    department: string,
    queueId?: number | null,
    startedAt: DateTime = DateTime.now()
  ): Promise<CsmOlaInstance | null> {
    const policy = await CsmOlaPolicy.query()
      .where('company_id', companyId)
      .where('is_active', true)
      .where((q) => {
        if (queueId) {
          q.where('queue_id', queueId).orWhere('department', department)
        } else {
          q.where('department', department)
        }
      })
      .preload('calendar')
      .orderByRaw('CASE WHEN queue_id IS NOT NULL THEN 0 ELSE 1 END ASC')
      .first()

    if (!policy) return null

    const calendar = policy.calendar || (await CsmBusinessCalendar.findOrFail(policy.calendarId))
    const calDef = businessCalendarService.toDefinition(calendar)

    const targetResponseAt = businessCalendarService.addBusinessMinutes(
      startedAt,
      policy.responseMinutes,
      calDef
    )
    const targetResolutionAt = businessCalendarService.addBusinessMinutes(
      startedAt,
      policy.resolutionMinutes,
      calDef
    )

    return CsmOlaInstance.create({
      companyId,
      workItemId,
      olaPolicyId: policy.id,
      queueId: queueId || policy.queueId || null,
      department: policy.department,
      status: 'active',
      startedAt,
      targetResponseAt,
      targetResolutionAt,
    })
  }

  async markResponded(
    olaInstanceId: number,
    companyId: number,
    now: DateTime = DateTime.now()
  ): Promise<CsmOlaInstance> {
    const inst = await CsmOlaInstance.query()
      .where('id', olaInstanceId)
      .where('company_id', companyId)
      .firstOrFail()

    inst.respondedAt = now
    if (now > inst.targetResponseAt && inst.status === 'active') {
      inst.status = 'breached'
      inst.breachedAt = now
    }
    await inst.save()
    return inst
  }

  async evaluateBreaches(companyId?: number, now: DateTime = DateTime.now()): Promise<number> {
    let query = CsmOlaInstance.query().where('status', 'active').preload('policy')
    if (companyId) query = query.where('company_id', companyId)

    const active = await query
    let breachedCount = 0
    const nowSql = now.toSQL()

    for (const inst of active) {
      const responseBreached = !inst.respondedAt && now > inst.targetResponseAt
      const resolutionBreached = !inst.completedAt && now > inst.targetResolutionAt

      if (responseBreached || resolutionBreached) {
        const escalatedTo = inst.policy?.escalationDepartment || 'Yönetim Eskalasyon'
        const claimed = await db.transaction(async (trx) => {
          const updated = await db
            .from('csm_ola_instances')
            .useTransaction(trx)
            .where('id', inst.id)
            .where('company_id', inst.companyId)
            .where('status', 'active')
            .update({
              status: 'breached',
              breached_at: nowSql,
              escalated_to: escalatedTo,
            })

          if (Number(updated || 0) === 0) return false

          await csmEventService.emit(
            'ola.breached',
            inst.workItemId,
            {
              olaInstanceId: inst.id,
              workItemId: inst.workItemId,
              department: inst.department,
              escalatedTo,
            },
            {
              companyId: inst.companyId,
              trx,
              eventId: `ola-breach-${inst.companyId}-${inst.id}`,
            }
          )
          return true
        })

        if (claimed) {
          breachedCount++
          await audit.log({
            module: 'helpdesk',
            action: 'OLA İhlali & Departman Eskalasyonu',
            entityType: 'csm_ola_instance',
            entityId: inst.id,
            summary: `Departman "${inst.department}" OLA süresini aştı → ${escalatedTo}.`,
          })
        }
      }
    }

    return breachedCount
  }
}

export default new OlaEngineService()
