import { test } from '@japa/runner'
import workItemService from '../../addons/helpdesk/services/work_item_service.ts'
import caseLifecycleService, {
  CaseLifecycleService,
} from '../../addons/helpdesk/services/case_lifecycle_service.ts'
import conversationService from '../../addons/helpdesk/services/conversation_service.ts'
import caseTaskService from '../../addons/helpdesk/services/case_task_service.ts'
import caseMergeService from '../../addons/helpdesk/services/case_merge_service.ts'
import HelpdeskTicket from '../../addons/helpdesk/models/helpdesk_ticket.ts'

test.group('CSM Phase 1 — Domain Services, Isolation & Security', (group) => {
  const createdIds: number[] = []

  group.teardown(async () => {
    if (createdIds.length > 0) {
      await HelpdeskTicket.query().whereIn('id', createdIds).delete()
    }
  })

  test('WorkItemService creates Case and Ticket with distinct Table-per-Type profiles', async ({
    assert,
  }) => {
    const caseItem = await workItemService.create({
      companyId: 1,
      workItemType: 'case',
      title: 'Phase 1 Case Profile Test',
      caseType: 'incident',
      isMajorCase: true,
      priority: 'high',
    })
    createdIds.push(caseItem.id)

    const ticketItem = await workItemService.create({
      companyId: 1,
      workItemType: 'ticket',
      title: 'Phase 1 Ticket Profile Test',
      ticketType: 'question',
      tags: ['vip', 'billing'],
      priority: 'medium',
    })
    createdIds.push(ticketItem.id)

    const loadedCase = await workItemService.findScopedOrFail(caseItem.id, 1)
    const loadedTicket = await workItemService.findScopedOrFail(ticketItem.id, 1)

    assert.equal(loadedCase.workItemType, 'case')
    assert.isNotNull(loadedCase.caseProfile)
    assert.isTrue(loadedCase.caseProfile.isMajorCase)
    assert.isNull(loadedCase.ticketProfile)

    assert.equal(loadedTicket.workItemType, 'ticket')
    assert.isNotNull(loadedTicket.ticketProfile)
    assert.deepEqual(loadedTicket.ticketProfile.tags, ['vip', 'billing'])
    assert.isNull(loadedTicket.caseProfile)
  })

  test('CaseLifecycleService enforces valid transitions and tracks reopenCount', async ({
    assert,
  }) => {
    assert.isFalse(CaseLifecycleService.canTransition('merged', 'open'))
    assert.isTrue(CaseLifecycleService.canTransition('new', 'in_progress'))

    const item = await workItemService.create({
      companyId: 1,
      workItemType: 'case',
      title: 'Lifecycle Transition Test',
    })
    createdIds.push(item.id)

    await caseLifecycleService.transition(item.id, 1, 'resolved', {
      resolutionCode: 'FIXED',
      rootCause: 'Config mismatch',
    })
    const reopened = await caseLifecycleService.transition(item.id, 1, 'in_progress')
    assert.equal(reopened.lifecycleStatus, 'in_progress')
    assert.equal(reopened.reopenCount, 1)
  })

  test('ConversationService strictly hides internal notes and side conversations from customers', async ({
    assert,
  }) => {
    const item = await workItemService.create({
      companyId: 1,
      workItemType: 'ticket',
      title: 'Message Visibility Isolation Test',
    })
    createdIds.push(item.id)

    await conversationService.postMessage({
      companyId: 1,
      workItemId: item.id,
      visibility: 'public',
      senderType: 'agent',
      senderName: 'Agent A',
      body: 'Merhaba, inceliyoruz.',
    })
    await conversationService.postMessage({
      companyId: 1,
      workItemId: item.id,
      visibility: 'internal',
      senderType: 'agent',
      senderName: 'Agent A',
      body: 'GIZLI IC NOT: Musteri SLA riskinde.',
    })
    await conversationService.postMessage({
      companyId: 1,
      workItemId: item.id,
      visibility: 'side_conversation',
      senderType: 'agent',
      senderName: 'Agent A',
      recipientLabel: 'Yazılım Ekibi',
      body: 'Logları kontrol eder misiniz?',
    })

    const agentMessages = await conversationService.listAgentTimeline(item.id, 1)
    const customerMessages = await conversationService.listCustomerVisibleMessages(item.id, 1)

    assert.equal(agentMessages.length, 3)
    assert.equal(customerMessages.length, 1)
    assert.equal(customerMessages[0].visibility, 'public')
  })

  test('CaseMergeService atomically moves messages and tasks and enforces multi-company isolation', async ({
    assert,
  }) => {
    const source = await workItemService.create({
      companyId: 1,
      workItemType: 'case',
      title: 'Duplicate Source Case',
    })
    const target = await workItemService.create({
      companyId: 1,
      workItemType: 'case',
      title: 'Master Target Case',
    })
    const otherCompany = await workItemService.create({
      companyId: 999,
      workItemType: 'case',
      title: 'Other Company Isolated Case',
    })
    createdIds.push(source.id, target.id, otherCompany.id)

    await conversationService.postMessage({
      companyId: 1,
      workItemId: source.id,
      visibility: 'public',
      senderType: 'customer',
      senderName: 'Müşteri',
      body: 'Ek bilgi mesajı',
    })
    await caseTaskService.create(source.id, 1, {
      title: 'Saha kontrolü',
      department: 'Teknik',
    })

    // Cross-company isolation check
    await assert.rejects(async () => {
      await workItemService.findScopedOrFail(otherCompany.id, 1)
    })
    await assert.rejects(async () => {
      await caseMergeService.merge(source.id, otherCompany.id, 1, 'Admin')
    })

    // Valid atomic merge
    const merged = await caseMergeService.merge(source.id, target.id, 1, 'Admin')
    assert.equal(merged.source.lifecycleStatus, 'merged')
    assert.equal(merged.source.mergedIntoId, target.id)

    const targetMessages = await conversationService.listAgentTimeline(target.id, 1)
    const targetTasks = await caseTaskService.listForWorkItem(target.id, 1)
    assert.isAtLeast(targetMessages.length, 2) // moved message + system merge note
    assert.equal(targetTasks.length, 1)
  })
})
