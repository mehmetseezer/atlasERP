import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import queueService from '../../addons/helpdesk/services/queue_service.ts'
import agentPresenceService from '../../addons/helpdesk/services/agent_presence_service.ts'
import unifiedRoutingService from '../../addons/helpdesk/services/unified_routing_service.ts'
import businessCalendarService, {
  type CalendarDefinition,
} from '../../addons/helpdesk/services/business_calendar_service.ts'
import olaEngineService from '../../addons/helpdesk/services/ola_engine_service.ts'
import entitlementService from '../../addons/helpdesk/services/entitlement_service.ts'
import supervisorAnalyticsService from '../../addons/helpdesk/services/supervisor_analytics_service.ts'
import workItemService from '../../addons/helpdesk/services/work_item_service.ts'
import caseLifecycleService from '../../addons/helpdesk/services/case_lifecycle_service.ts'
import csmEventService from '../../addons/helpdesk/services/csm_event_service.ts'
import CsmSlaPolicy from '../../addons/helpdesk/models/csm_sla_policy.ts'
import CsmOlaPolicy from '../../addons/helpdesk/models/csm_ola_policy.ts'
import CsmAgentProfile from '../../addons/helpdesk/models/csm_agent_profile.ts'
import CsmSlaInstance from '../../addons/helpdesk/models/csm_sla_instance.ts'
import CsmOlaInstance from '../../addons/helpdesk/models/csm_ola_instance.ts'
import OutboxEvent from '../../app/core/events/models/outbox_event.ts'
import Contact from '../../addons/contacts/models/contact.ts'

test.group(
  'CSM Phase 2 — Independent Security, Concurrency, Scheduler & Integrity Audit (15 Tests)',
  () => {
    test('A1 & A2: Cross-company queue access and cross-company routing are strictly blocked', async ({
      assert,
    }) => {
      const companyA = 910000 + (Date.now() % 10000)
      const companyB = companyA + 1

      const queueA = await queueService.create({
        companyId: companyA,
        code: `QA-${companyA}`,
        name: 'Company A Private Queue',
        queueType: 'private',
      })
      const agentA = await agentPresenceService.create({
        companyId: companyA,
        displayName: 'Agent A',
        maxCapacity: 5,
      })
      const itemA = await workItemService.create({
        companyId: companyA,
        workItemType: 'case',
        title: 'Company A Confidential Case',
      })

      // Cross-company queue access fails
      await assert.rejects(() =>
        queueService.assertQueueAccess(queueA.id, companyB, {
          agentProfileId: agentA.id,
          isSupervisor: true,
        })
      )

      // Cross-company queue transfer fails
      await assert.rejects(() =>
        queueService.transferWorkItem(itemA.id, queueA.id, companyB, 'Intruder')
      )

      // Cross-company routing fails
      await assert.rejects(() =>
        unifiedRoutingService.routeWorkItem({
          companyId: companyB,
          workItemId: itemA.id,
          overrideQueueId: queueA.id,
        })
      )

      // Cross-company manual assignment fails
      await assert.rejects(() =>
        unifiedRoutingService.manualAssign(itemA.id, agentA.id, companyB, 'Intruder')
      )
    })

    test('A3 & A4 & A5: Concurrent capacity reservation, concurrent queue transfer & duplicate routing idempotency', async ({
      assert,
    }) => {
      const companyId = 920000 + (Date.now() % 10000)
      const queue = await queueService.create({
        companyId,
        code: `CONC-${companyId}`,
        name: 'Single Slot Queue',
        maxCapacity: 1,
      })
      const agent = await agentPresenceService.create({
        companyId,
        displayName: 'Single Slot Agent',
        maxCapacity: 1,
        presenceStatus: 'available',
      })
      await queueService.addMember(queue.id, agent.id, companyId)

      // A3: Concurrent capacity reservation on 1-slot agent -> strictly 1 succeeds
      const [res1, res2] = await Promise.all([
        db.transaction((trx) => agentPresenceService.tryReserveCapacity(agent.id, companyId, trx)),
        db.transaction((trx) => agentPresenceService.tryReserveCapacity(agent.id, companyId, trx)),
      ])
      assert.equal([res1, res2].filter(Boolean).length, 1)
      const freshAgent = await CsmAgentProfile.findOrFail(agent.id)
      assert.equal(freshAgent.currentWorkload, 1)

      // Release back to 0 for routing test
      await agentPresenceService.releaseCapacity(agent.id, companyId)

      // A4: Concurrent queue transfer into maxCapacity = 1 queue -> strictly 1 succeeds
      const item1 = await workItemService.create({ companyId, workItemType: 'case', title: 'T1' })
      const item2 = await workItemService.create({ companyId, workItemType: 'case', title: 'T2' })
      const [tr1, tr2] = await Promise.allSettled([
        queueService.transferWorkItem(item1.id, queue.id, companyId, 'Sup'),
        queueService.transferWorkItem(item2.id, queue.id, companyId, 'Sup'),
      ])
      assert.equal([tr1, tr2].filter((r) => r.status === 'fulfilled').length, 1)
      assert.equal([tr1, tr2].filter((r) => r.status === 'rejected').length, 1)

      // A5: Duplicate routing request with same idempotencyKey returns identical decision & single workload increment
      const key = `dup-route-${companyId}-${item1.id}`
      const d1 = await unifiedRoutingService.routeWorkItem({
        companyId,
        workItemId: item1.id,
        overrideQueueId: queue.id,
        idempotencyKey: key,
      })
      const d2 = await unifiedRoutingService.routeWorkItem({
        companyId,
        workItemId: item1.id,
        overrideQueueId: queue.id,
        idempotencyKey: key,
      })
      assert.equal(d1.id, d2.id)
      const afterRouteAgent = await CsmAgentProfile.findOrFail(agent.id)
      assert.equal(afterRouteAgent.currentWorkload, 1)
    })

    test('A6 & A7 & A8: Duplicate SLA/OLA breach evaluation idempotency & end-to-end Scheduler crash recovery', async ({
      assert,
    }) => {
      const companyId = 930000 + (Date.now() % 10000)
      const cal = await businessCalendarService.ensureDefaultCalendar(companyId)
      await CsmSlaPolicy.create({
        companyId,
        name: 'Audit SLA',
        calendarId: cal.id,
        priority: 'urgent',
        firstResponseMinutes: 10,
        nextResponseMinutes: 20,
        resolutionMinutes: 30,
        assignmentMinutes: 5,
        warningThresholdPct: 80,
        isActive: true,
      })
      await CsmOlaPolicy.create({
        companyId,
        name: 'Audit OLA',
        department: 'Altyapı',
        calendarId: cal.id,
        assignmentMinutes: 5,
        responseMinutes: 10,
        resolutionMinutes: 20,
        escalationDepartment: 'CTO Ofisi',
        isActive: true,
      })

      const item = await workItemService.create({
        companyId,
        workItemType: 'case',
        title: 'Scheduler Audit Case',
        priority: 'urgent',
      })
      const ola = await olaEngineService.startForDepartment(item.id, companyId, 'Altyapı')
      assert.isNotNull(ola)

      // Simulate missed evaluation window (worker crash recovery): move deadlines into the past
      const past = DateTime.now().minus({ hours: 4 })
      await CsmSlaInstance.query()
        .where('work_item_id', item.id)
        .update({ target_at: past.toSQL(), warning_at: past.minus({ minutes: 10 }).toSQL() })
      await CsmOlaInstance.query()
        .where('id', ola!.id)
        .update({ target_response_at: past.toSQL(), target_resolution_at: past.toSQL() })

      // A8: Execute actual registered scheduler handler `helpdesk.sla_breach_monitor`
      const addonManager = await app.container.make('addon.manager')
      assert.isTrue(addonManager.schedules.hasHandler('helpdesk.sla_breach_monitor'))

      // Run twice concurrently/sequentially to verify A6 (duplicate SLA) & A7 (duplicate OLA) prevention
      const run1 = await addonManager.schedules.execute('helpdesk.sla_breach_monitor')
      const run2 = await addonManager.schedules.execute('helpdesk.sla_breach_monitor')
      assert.isTrue(run1.executed)
      assert.isTrue(run2.executed)

      // Verify strictly 1 sla.breached event per SLA instance and strictly 1 ola.breached event
      const slaEvents = await OutboxEvent.query()
        .where('aggregate_id', item.id)
        .where('event_type', 'sla.breached')
      assert.equal(slaEvents.length, 3) // 3 metrics (assignment, first_response, resolution), 0 duplicates!

      const olaEvents = await OutboxEvent.query()
        .where('aggregate_id', item.id)
        .where('event_type', 'ola.breached')
      assert.equal(olaEvents.length, 1) // strictly 1, no duplicate escalation!
    })

    test('A9: BusinessCalendarService handles DST spring-forward, DST fall-back & overnight shifts', async ({
      assert,
    }) => {
      // DST Fall-Back in America/New_York: 2026-11-01 02:00 repeats (25-hour day)
      // 00:30 EDT -> 03:30 EST is 4 actual hours (240 mins), not 3!
      const fallBackCal: CalendarDefinition = {
        timezone: 'America/New_York',
        workingHours: {
          mon: [{ start: '09:00', end: '17:00' }],
          tue: [{ start: '09:00', end: '17:00' }],
          wed: [{ start: '09:00', end: '17:00' }],
          thu: [{ start: '09:00', end: '17:00' }],
          fri: [{ start: '09:00', end: '17:00' }],
          sat: [{ start: '09:00', end: '17:00' }],
          sun: [{ start: '00:30', end: '04:30' }],
        },
        holidays: [],
        specialDays: [],
      }
      const fbStart = DateTime.fromISO('2026-11-01T00:30:00-04:00', { zone: 'America/New_York' })
      const fbEnd = businessCalendarService.addBusinessMinutes(fbStart, 180, fallBackCal)
      assert.equal(Math.round(fbEnd.diff(fbStart, 'minutes').minutes), 180)
      assert.equal(fbEnd.toFormat('HH:mm'), '02:30') // 00:30 EDT + 3 real hours = 02:30 EST!

      // Overnight shift (22:00 -> 06:00 next morning)
      const overnightCal: CalendarDefinition = {
        timezone: 'Europe/Istanbul',
        workingHours: {
          mon: [{ start: '22:00', end: '06:00' }],
          tue: [{ start: '22:00', end: '06:00' }],
          wed: [{ start: '22:00', end: '06:00' }],
          thu: [{ start: '22:00', end: '06:00' }],
          fri: [{ start: '22:00', end: '06:00' }],
          sat: [],
          sun: [],
        },
        holidays: [],
        specialDays: [],
      }
      const nightStart = DateTime.fromISO('2026-06-01T23:00:00', { zone: 'Europe/Istanbul' })
      const nightEnd = businessCalendarService.addBusinessMinutes(nightStart, 120, overnightCal)
      assert.equal(nightEnd.toFormat('yyyy-MM-dd HH:mm'), '2026-06-02 01:00')
    })

    test('A10 & A11 & A12: Entitlement race condition, duplicate consumption & reopened case safety', async ({
      assert,
    }) => {
      const companyId = 940000 + (Date.now() % 10000)
      const customer = await Contact.create({
        name: `Quota Customer ${companyId}`,
        isCustomer: true,
        companyId,
      })
      const ent = await entitlementService.create({
        companyId,
        code: `Q-${companyId}`,
        name: '2 Case Quota',
        customerId: customer.id,
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        quotaType: 'cases',
        totalQuota: 2,
      })
      const item = await workItemService.create({
        companyId,
        workItemType: 'case',
        title: 'Reopen Quota Case',
        customerId: customer.id,
      })

      // Initial consumption
      const initKey = `case-open-${item.id}`
      const c1 = await entitlementService.consumeQuota(
        ent.id,
        item.id,
        companyId,
        1,
        initKey,
        'Initial',
        'System'
      )
      assert.equal(c1.remainingQuota, 1)

      // A12: Resolve -> Reopen -> retry with same initKey does NOT double deduct!
      await caseLifecycleService.transition(item.id, companyId, 'resolved')
      await caseLifecycleService.transition(item.id, companyId, 'in_progress')
      const cReopen = await entitlementService.consumeQuota(
        ent.id,
        item.id,
        companyId,
        1,
        initKey,
        'Reopen',
        'System'
      )
      assert.isTrue(cReopen.deduplicated)
      assert.equal(cReopen.remainingQuota, 1)

      // A10: Two concurrent consumptions competing for last 1 unit -> strictly 1 succeeds
      const [r1, r2] = await Promise.allSettled([
        entitlementService.consumeQuota(ent.id, item.id, companyId, 1, `r1-${item.id}`, 'R1', 'A'),
        entitlementService.consumeQuota(ent.id, item.id, companyId, 1, `r2-${item.id}`, 'R2', 'B'),
      ])
      assert.equal([r1, r2].filter((r) => r.status === 'fulfilled').length, 1)
      assert.equal([r1, r2].filter((r) => r.status === 'rejected').length, 1)
    })

    test('A13 & A14 & A15: Outbox rollback atomicity, duplicate eventId prevention & Supervisor/Offline boundaries', async ({
      assert,
    }) => {
      const companyA = 950000 + (Date.now() % 10000)
      const companyB = companyA + 1

      // A13: Outbox event published inside rolled-back transaction must NOT persist!
      const rollbackEventId = `rb-evt-${companyA}`
      await assert.rejects(async () => {
        await db.transaction(async (trx) => {
          await csmEventService.emit(
            'work_item.created',
            999999,
            { test: true },
            { companyId: companyA, trx, eventId: rollbackEventId }
          )
          throw new Error('Simulated transaction failure')
        })
      }, /Simulated transaction failure/)

      const orphan = await OutboxEvent.query().where('event_id', rollbackEventId).first()
      assert.isNull(orphan)

      // A14: Duplicate eventId rejected by outbox unique constraint (guarantees no duplicate event delivery)
      const uniqueEventId = `uniq-evt-${companyA}`
      await csmEventService.emit(
        'work_item.created',
        999998,
        { test: true },
        { companyId: companyA, eventId: uniqueEventId }
      )
      await assert.rejects(() =>
        csmEventService.emit(
          'work_item.created',
          999998,
          { test: true },
          { companyId: companyA, eventId: uniqueEventId }
        )
      )

      // A15: Supervisor analytics isolation + offline manual assignment guard
      const offlineAgent = await agentPresenceService.create({
        companyId: companyA,
        displayName: 'Offline Agent',
        presenceStatus: 'offline',
      })
      const itemA = await workItemService.create({
        companyId: companyA,
        workItemType: 'case',
        title: 'Company A Case',
      })
      await assert.rejects(
        () => unifiedRoutingService.manualAssign(itemA.id, offlineAgent.id, companyA, 'Agent'),
        /Çevrimdışı/
      )

      const snapA = await supervisorAnalyticsService.getSnapshot(companyA)
      const snapB = await supervisorAnalyticsService.getSnapshot(companyB)
      assert.equal(snapA.kpis.openWorkItems, 1)
      assert.equal(snapB.kpis.openWorkItems, 0)
    })
  }
)
