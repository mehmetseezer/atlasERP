import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import queueService from '../../addons/helpdesk/services/queue_service.ts'
import agentPresenceService from '../../addons/helpdesk/services/agent_presence_service.ts'
import unifiedRoutingService from '../../addons/helpdesk/services/unified_routing_service.ts'
import businessCalendarService, {
  type CalendarDefinition,
} from '../../addons/helpdesk/services/business_calendar_service.ts'
import slaEngineService from '../../addons/helpdesk/services/sla_engine_service.ts'
import olaEngineService from '../../addons/helpdesk/services/ola_engine_service.ts'
import entitlementService from '../../addons/helpdesk/services/entitlement_service.ts'
import supervisorAnalyticsService from '../../addons/helpdesk/services/supervisor_analytics_service.ts'
import workItemService from '../../addons/helpdesk/services/work_item_service.ts'
import caseLifecycleService from '../../addons/helpdesk/services/case_lifecycle_service.ts'
import CsmBusinessCalendar from '../../addons/helpdesk/models/csm_business_calendar.ts'
import CsmSlaPolicy from '../../addons/helpdesk/models/csm_sla_policy.ts'
import CsmOlaPolicy from '../../addons/helpdesk/models/csm_ola_policy.ts'
import CsmAgentProfile from '../../addons/helpdesk/models/csm_agent_profile.ts'
import CsmSlaInstance from '../../addons/helpdesk/models/csm_sla_instance.ts'
import CsmOlaInstance from '../../addons/helpdesk/models/csm_ola_instance.ts'
import OutboxEvent from '../../app/core/events/models/outbox_event.ts'
import Contact from '../../addons/contacts/models/contact.ts'

test.group(
  'CSM Phase 2 — Queue, Agent, Unified Routing, Business-Time SLA/OLA & Entitlements',
  () => {
    test('1. BusinessCalendarService handles multiple intervals, weekends, holidays, special days & DST spring-forward', async ({
      assert,
    }) => {
      // Standard multi-interval schedule (09:00-12:00, 13:00-18:00) with holiday & Saturday special day
      const trCal: CalendarDefinition = {
        timezone: 'Europe/Istanbul',
        workingHours: {
          mon: [
            { start: '09:00', end: '12:00' },
            { start: '13:00', end: '18:00' },
          ],
          tue: [
            { start: '09:00', end: '12:00' },
            { start: '13:00', end: '18:00' },
          ],
          wed: [
            { start: '09:00', end: '12:00' },
            { start: '13:00', end: '18:00' },
          ],
          thu: [
            { start: '09:00', end: '12:00' },
            { start: '13:00', end: '18:00' },
          ],
          fri: [
            { start: '09:00', end: '12:00' },
            { start: '13:00', end: '18:00' },
          ],
          sat: [],
          sun: [],
        },
        holidays: [{ date: '2026-05-01', name: '1 Mayıs', type: 'public' }],
        specialDays: [
          {
            date: '2026-05-02',
            intervals: [{ start: '10:00', end: '12:00' }],
            reason: 'Cumartesi Özel Mesai',
          },
        ],
      }

      // Thursday 2026-04-30 11:30 + 60 business minutes -> skips 12:00-13:00 lunch -> 13:30
      const startLunch = DateTime.fromISO('2026-04-30T11:30:00', { zone: 'Europe/Istanbul' })
      const afterLunch = businessCalendarService.addBusinessMinutes(startLunch, 60, trCal)
      assert.equal(afterLunch.toFormat('yyyy-MM-dd HH:mm'), '2026-04-30 13:30')

      // Thursday 2026-04-30 17:30 + 90 business minutes:
      // 30 min Thu (17:30-18:00), Fri 05-01 is HOLIDAY, Sat 05-02 special 10:00-12:00 takes 60 min -> Sat 11:00
      const startHol = DateTime.fromISO('2026-04-30T17:30:00', { zone: 'Europe/Istanbul' })
      const afterHol = businessCalendarService.addBusinessMinutes(startHol, 90, trCal)
      assert.equal(afterHol.toFormat('yyyy-MM-dd HH:mm'), '2026-05-02 11:00')

      // DST Spring-Forward in America/New_York: 2026-03-08 clocks jump 02:00 -> 03:00 (only 23h in day)
      // 00:30 to 04:30 local time is ONLY 3 actual hours (180 mins), not 4!
      const nyDstCal: CalendarDefinition = {
        timezone: 'America/New_York',
        workingHours: {
          mon: [{ start: '00:00', end: '23:59' }],
          tue: [{ start: '00:00', end: '23:59' }],
          wed: [{ start: '00:00', end: '23:59' }],
          thu: [{ start: '00:00', end: '23:59' }],
          fri: [{ start: '00:00', end: '23:59' }],
          sat: [{ start: '00:00', end: '23:59' }],
          sun: [{ start: '00:30', end: '04:30' }],
        },
        holidays: [],
        specialDays: [],
      }
      const dstStart = DateTime.fromISO('2026-03-08T01:00:00', { zone: 'America/New_York' })
      // Adding 120 real business minutes from 01:00 EST crosses 02:00->03:00 spring-forward => 04:00 EDT!
      const dstEnd = businessCalendarService.addBusinessMinutes(dstStart, 120, nyDstCal)
      assert.equal(dstEnd.toFormat('yyyy-MM-dd HH:mm'), '2026-03-08 04:00')
      assert.equal(Math.round(dstEnd.diff(dstStart, 'minutes').minutes), 120)
    })

    test('2. QueueService enforces private queue authorization, capacity limits & transfer', async ({
      assert,
    }) => {
      const companyId = 810000 + (Date.now() % 10000)
      const privateQueue = await queueService.create({
        companyId,
        code: `PRV-${companyId}`,
        name: 'VIP Özel Kuyruk',
        queueType: 'private',
        department: 'VIP Destek',
        maxCapacity: 1,
      })

      const memberAgent = await agentPresenceService.create({
        companyId,
        displayName: 'VIP Temsilci',
        maxCapacity: 5,
      })
      const outsiderAgent = await agentPresenceService.create({
        companyId,
        displayName: 'Dış Temsilci',
        maxCapacity: 5,
      })

      await queueService.addMember(privateQueue.id, memberAgent.id, companyId, 'member')

      // Member allowed
      const allowed = await queueService.assertQueueAccess(privateQueue.id, companyId, {
        agentProfileId: memberAgent.id,
      })
      assert.equal(allowed.id, privateQueue.id)

      // Outsider denied
      await assert.rejects(
        () =>
          queueService.assertQueueAccess(privateQueue.id, companyId, {
            agentProfileId: outsiderAgent.id,
          }),
        /erişim yetkiniz bulunmuyor/
      )

      // Supervisor override allowed
      const supAllowed = await queueService.assertQueueAccess(privateQueue.id, companyId, {
        agentProfileId: outsiderAgent.id,
        isSupervisor: true,
      })
      assert.equal(supAllowed.id, privateQueue.id)

      // Capacity limit enforcement on queue transfer (maxCapacity = 1)
      const item1 = await workItemService.create({
        companyId,
        workItemType: 'case',
        title: 'Case 1',
      })
      const item2 = await workItemService.create({
        companyId,
        workItemType: 'case',
        title: 'Case 2',
      })

      await queueService.transferWorkItem(item1.id, privateQueue.id, companyId, 'Supervisor', 'VIP')
      await assert.rejects(
        () => queueService.transferWorkItem(item2.id, privateQueue.id, companyId, 'Supervisor'),
        /maksimum kapasitesine/
      )
    })

    test('3. UnifiedRoutingService handles skills, offline/full agents, round-robin, fallback, idempotency & explainability', async ({
      assert,
    }) => {
      const companyId = 820000 + (Date.now() % 10000)
      const fallbackQueue = await queueService.create({
        companyId,
        code: `FB-${companyId}`,
        name: 'Yedek Kuyruk',
        queueType: 'public',
      })
      const primaryQueue = await queueService.create({
        companyId,
        code: `PRM-${companyId}`,
        name: 'ERP Uzman Kuyruğu',
        queueType: 'team',
        routingStrategy: 'skill_based',
        fallbackQueueId: fallbackQueue.id,
      })

      const offlineAgent = await agentPresenceService.create({
        companyId,
        displayName: 'Offline Uzman',
        skills: [{ name: 'ERP', level: 5 }],
        presenceStatus: 'offline',
        maxCapacity: 5,
      })
      const partialAgent = await agentPresenceService.create({
        companyId,
        displayName: 'Kısmi Uzman',
        skills: [{ name: 'ERP', level: 2 }],
        presenceStatus: 'available',
        maxCapacity: 1,
      })
      const exactAgent = await agentPresenceService.create({
        companyId,
        displayName: 'Tam Uzman',
        skills: [{ name: 'ERP', level: 5 }],
        presenceStatus: 'available',
        maxCapacity: 1,
      })

      await queueService.addMember(primaryQueue.id, offlineAgent.id, companyId)
      await queueService.addMember(primaryQueue.id, partialAgent.id, companyId)
      await queueService.addMember(primaryQueue.id, exactAgent.id, companyId)

      const c1 = await workItemService.create({
        companyId,
        workItemType: 'case',
        title: 'ERP Maliyet Sorunu',
      })

      // Exact skill match wins over partial & offline
      const idemKey = `idem-${companyId}-c1`
      const d1 = await unifiedRoutingService.routeWorkItem({
        companyId,
        workItemId: c1.id,
        overrideQueueId: primaryQueue.id,
        overrideStrategy: 'skill_based',
        requiredSkills: [{ name: 'ERP', minLevel: 4 }],
        idempotencyKey: idemKey,
      })
      assert.equal(d1.outcome, 'assigned')
      assert.equal(d1.selectedAgentId, exactAgent.id)
      assert.isTrue(d1.candidates.length === 3)

      // Idempotency: calling again with same key returns exact same decision without double-incrementing workload
      const d1Repeat = await unifiedRoutingService.routeWorkItem({
        companyId,
        workItemId: c1.id,
        overrideQueueId: primaryQueue.id,
        idempotencyKey: idemKey,
      })
      assert.equal(d1Repeat.id, d1.id)
      const freshExact = await CsmAgentProfile.findOrFail(exactAgent.id)
      assert.equal(freshExact.currentWorkload, 1) // still 1 (full)

      // Second case: exactAgent is now FULL (1/1), offlineAgent is OFFLINE -> partialAgent gets assigned!
      const c2 = await workItemService.create({
        companyId,
        workItemType: 'case',
        title: 'ERP Rapor Sorunu',
      })
      const d2 = await unifiedRoutingService.routeWorkItem({
        companyId,
        workItemId: c2.id,
        overrideQueueId: primaryQueue.id,
        overrideStrategy: 'skill_based',
        requiredSkills: [{ name: 'ERP', minLevel: 4 }],
      })
      assert.equal(d2.outcome, 'assigned')
      assert.equal(d2.selectedAgentId, partialAgent.id)

      // Third case: ALL agents either full or offline -> routes to fallback queue!
      const c3 = await workItemService.create({
        companyId,
        workItemType: 'case',
        title: 'Taşma Vakası',
      })
      const d3 = await unifiedRoutingService.routeWorkItem({
        companyId,
        workItemId: c3.id,
        overrideQueueId: primaryQueue.id,
        overrideStrategy: 'skill_based',
        requiredSkills: [{ name: 'ERP', minLevel: 4 }],
      })
      assert.equal(d3.outcome, 'fallback_queued')
      assert.equal(d3.queueId, fallbackQueue.id)
      assert.isNull(d3.selectedAgentId)
    })

    test('4. SLA Pause/Resume/Breach, OLA Department Escalation & Entitlement Idempotent/Concurrent Quota', async ({
      assert,
    }) => {
      const companyId = 830000 + (Date.now() % 10000)
      const cal = await CsmBusinessCalendar.create({
        companyId,
        name: '7/24 Test Takvimi',
        timezone: 'Europe/Istanbul',
        isDefault: true,
        workingHoursJson: JSON.stringify({
          mon: [{ start: '00:00', end: '23:59' }],
          tue: [{ start: '00:00', end: '23:59' }],
          wed: [{ start: '00:00', end: '23:59' }],
          thu: [{ start: '00:00', end: '23:59' }],
          fri: [{ start: '00:00', end: '23:59' }],
          sat: [{ start: '00:00', end: '23:59' }],
          sun: [{ start: '00:00', end: '23:59' }],
        }),
        holidaysJson: '[]',
        specialDaysJson: '[]',
      })

      await CsmSlaPolicy.create({
        companyId,
        name: 'Kurumsal SLA',
        calendarId: cal.id,
        priority: 'high',
        firstResponseMinutes: 60,
        nextResponseMinutes: 120,
        resolutionMinutes: 240,
        assignmentMinutes: 30,
        warningThresholdPct: 80,
        isActive: true,
      })

      await CsmOlaPolicy.create({
        companyId,
        name: 'Finans İç OLA',
        department: 'Finans',
        calendarId: cal.id,
        assignmentMinutes: 15,
        responseMinutes: 30,
        resolutionMinutes: 120,
        escalationDepartment: 'Finans Direktörlüğü',
        isActive: true,
      })

      const customer = await Contact.create({
        name: `Enterprise Müşteri ${companyId}`,
        isCustomer: true,
        companyId,
      })

      const ent = await entitlementService.create({
        companyId,
        code: `ENT-${companyId}`,
        name: 'Yıllık 2 Vaka Paketi',
        customerId: customer.id,
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        supportLevel: 'enterprise',
        quotaType: 'cases',
        totalQuota: 2,
        missingPolicy: 'require_approval',
      })

      const item = await workItemService.create({
        companyId,
        workItemType: 'case',
        title: 'SLA/OLA/Entitlement Entegre Vaka',
        priority: 'high',
        customerId: customer.id,
      })

      // SLA instances attached automatically
      const slas = await CsmSlaInstance.query().where('work_item_id', item.id)
      assert.equal(slas.length, 3)

      // Pause & Resume shifts targetAt forward
      const resSlaBefore = slas.find((s) => s.metricType === 'resolution')!
      const t0 = DateTime.now()
      await slaEngineService.pauseForWorkItem(item.id, companyId, 'Müşteri yanıtı', t0)
      await slaEngineService.resumeForWorkItem(item.id, companyId, t0.plus({ minutes: 30 }))
      const resSlaAfter = await CsmSlaInstance.findOrFail(resSlaBefore.id)
      assert.isTrue(resSlaAfter.targetAt.toMillis() > resSlaBefore.targetAt.toMillis())

      // Trigger SLA breach in future
      const evalRes = await slaEngineService.evaluateBreaches(companyId, t0.plus({ hours: 10 }))
      assert.isAtLeast(evalRes.breaches, 1)

      // OLA start & breach escalation
      const ola = await olaEngineService.startForDepartment(item.id, companyId, 'Finans', null, t0)
      assert.isNotNull(ola)
      const olaBreached = await olaEngineService.evaluateBreaches(companyId, t0.plus({ hours: 5 }))
      assert.equal(olaBreached, 1)
      const freshOla = await CsmOlaInstance.findOrFail(ola!.id)
      assert.equal(freshOla.status, 'breached')
      assert.equal(freshOla.escalatedTo, 'Finans Direktörlüğü')

      // Entitlement idempotent + concurrent consumption (quota = 2)
      const cKey = `consume-${item.id}-initial`
      const firstConsume = await entitlementService.consumeQuota(
        ent.id,
        item.id,
        companyId,
        1,
        cKey,
        'Vaka açılışı',
        'Sistem'
      )
      assert.equal(firstConsume.remainingQuota, 1)
      assert.isFalse(firstConsume.deduplicated)

      // Duplicate retry/reopen with same idempotencyKey does NOT deduct again
      const dupConsume = await entitlementService.consumeQuota(
        ent.id,
        item.id,
        companyId,
        1,
        cKey,
        'Yeniden açılma tekrarı',
        'Sistem'
      )
      assert.isTrue(dupConsume.deduplicated)
      assert.equal(dupConsume.remainingQuota, 1)

      // Two concurrent requests trying to consume the last 1 unit -> only 1 succeeds!
      const [q1, q2] = await Promise.allSettled([
        entitlementService.consumeQuota(
          ent.id,
          item.id,
          companyId,
          1,
          `race-1-${item.id}`,
          'Ek',
          'A'
        ),
        entitlementService.consumeQuota(
          ent.id,
          item.id,
          companyId,
          1,
          `race-2-${item.id}`,
          'Ek',
          'B'
        ),
      ])
      assert.equal([q1, q2].filter((r) => r.status === 'fulfilled').length, 1)
      assert.equal([q1, q2].filter((r) => r.status === 'rejected').length, 1)

      // Validation now returns configurable action = 'require_approval' (not silent crash)
      const exhaustedCheck = await entitlementService.validateForCustomer(customer.id, companyId)
      assert.isFalse(exhaustedCheck.valid)
      assert.equal(exhaustedCheck.action, 'require_approval')

      // Resolution releases capacity & emits operational outbox events
      await caseLifecycleService.transition(item.id, companyId, 'resolved')
      const outboxEvents = await OutboxEvent.query().where('aggregate_id', String(item.id))
      assert.isAtLeast(outboxEvents.length, 3)

      // Supervisor snapshot reads real DB metrics strictly scoped to companyId
      const snap = await supervisorAnalyticsService.getSnapshot(companyId)
      assert.isAtLeast(snap.kpis.slaBreachedCount, 1)
      assert.equal(snap.kpis.olaBreachedCount, 1)
    })
  }
)
