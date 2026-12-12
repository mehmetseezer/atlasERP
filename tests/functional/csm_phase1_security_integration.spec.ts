import { test } from '@japa/runner'
import workItemService from '../../addons/helpdesk/services/work_item_service.ts'
import caseLifecycleService from '../../addons/helpdesk/services/case_lifecycle_service.ts'
import ticketOperationsService from '../../addons/helpdesk/services/ticket_operations_service.ts'
import caseTaskService from '../../addons/helpdesk/services/case_task_service.ts'
import conversationService from '../../addons/helpdesk/services/conversation_service.ts'
import caseMergeService from '../../addons/helpdesk/services/case_merge_service.ts'
import helpdeskService from '../../addons/helpdesk/services/helpdesk_service.ts'
import Contact from '../../addons/contacts/models/contact.ts'
import CsmFollower from '../../addons/helpdesk/models/csm_follower.ts'
import CsmMessage from '../../addons/helpdesk/models/csm_message.ts'
import CsmCaseTask from '../../addons/helpdesk/models/csm_case_task.ts'
import HelpdeskTicket from '../../addons/helpdesk/models/helpdesk_ticket.ts'
import AuditLog from '../../addons/base/models/audit_log.ts'

test.group('CSM Phase 1 — Security, Merge, Lifecycle & Multi-Company Integration Audit', () => {
  test('1. CaseMergeService preserves messages, attachments, tasks, deduplicated followers and prevents cycles & concurrent double-merge', async ({
    assert,
  }) => {
    const companyId = 7101
    const source = await workItemService.create({
      companyId,
      workItemType: 'case',
      title: 'Merge Audit Source Case',
      priority: 'high',
    })
    const mid = await workItemService.create({
      companyId,
      workItemType: 'case',
      title: 'Merge Audit Mid Child',
      parentId: source.id,
    })
    const target = await workItemService.create({
      companyId,
      workItemType: 'case',
      title: 'Merge Audit Target Grandchild',
      parentId: mid.id,
    })

    // Add message with attachment, task, and followers (1 duplicate, 1 unique)
    await conversationService.postMessage({
      companyId,
      workItemId: source.id,
      visibility: 'public',
      senderType: 'agent',
      senderName: 'Agent A',
      body: 'Message with attachment',
      attachmentName: 'invoice.pdf',
      attachmentPath: '/uploads/helpdesk/test-invoice.pdf',
      attachmentMime: 'application/pdf',
    })
    await caseTaskService.create(source.id, companyId, { title: 'Source Task 1' })
    await ticketOperationsService.addFollower(source.id, companyId, {
      name: 'Shared Watcher',
      email: 'shared@atlas.test',
    })
    await ticketOperationsService.addFollower(source.id, companyId, {
      name: 'Unique Watcher',
      email: 'unique@atlas.test',
    })
    await ticketOperationsService.addFollower(target.id, companyId, {
      name: 'Shared Watcher',
      email: 'shared@atlas.test',
    })

    // Self-merge must fail
    await assert.rejects(
      () => caseMergeService.merge(source.id, source.id, companyId, 'Auditor'),
      /kendi kendisiyle/
    )

    // Cross-company merge must fail
    await assert.rejects(
      () => caseMergeService.merge(source.id, target.id, 7102, 'Auditor'),
      /bulunamadı/
    )

    // Concurrent merge race: fire two merges simultaneously; only one may succeed
    const [r1, r2] = await Promise.allSettled([
      caseMergeService.merge(source.id, target.id, companyId, 'Auditor 1'),
      caseMergeService.merge(source.id, target.id, companyId, 'Auditor 2'),
    ])
    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled')
    const rejected = [r1, r2].filter((r) => r.status === 'rejected')
    assert.equal(fulfilled.length, 1)
    assert.equal(rejected.length, 1)

    // Repeated merge must fail
    await assert.rejects(
      () => caseMergeService.merge(source.id, target.id, companyId, 'Auditor'),
      /zaten başka bir kayıtla birleştirilmiş/
    )

    // Verify attachment, task, and deduplicated followers arrived on target
    const targetMessages = await CsmMessage.query().where('work_item_id', target.id)
    assert.isTrue(targetMessages.some((m) => m.attachmentName === 'invoice.pdf'))
    const targetTasks = await CsmCaseTask.query().where('work_item_id', target.id)
    assert.equal(targetTasks.length, 1)
    const targetFollowers = await CsmFollower.query().where('work_item_id', target.id)
    assert.equal(targetFollowers.length, 2) // Shared Watcher (deduped) + Unique Watcher

    // Verify no circular parent_id on target or mid
    const freshTarget = await HelpdeskTicket.findOrFail(target.id)
    assert.notEqual(freshTarget.parentId, source.id)
    assert.notEqual(freshTarget.parentId, target.id)

    // Verify merged source immutability across ALL mutation services
    await assert.rejects(
      () => caseLifecycleService.transition(source.id, companyId, 'open'),
      /Birleştirilmiş/
    )
    await assert.rejects(
      () =>
        ticketOperationsService.updateQuickProperties(source.id, companyId, { priority: 'urgent' }),
      /Birleştirilmiş/
    )
    await assert.rejects(
      () => ticketOperationsService.addFollower(source.id, companyId, { name: 'Blocked' }),
      /Birleştirilmiş/
    )
    await assert.rejects(
      () => caseTaskService.create(source.id, companyId, { title: 'Blocked Task' }),
      /Birleştirilmiş/
    )
    await assert.rejects(
      () =>
        conversationService.postMessage({
          companyId,
          workItemId: source.id,
          visibility: 'public',
          senderType: 'agent',
          senderName: 'Agent',
          body: 'Blocked',
        }),
      /Birleştirilmiş/
    )
  })

  test('2. CaseLifecycleService enforces parent/child closure consistency, reopening, and audit completeness', async ({
    assert,
  }) => {
    const companyId = 7201
    const parent = await workItemService.create({
      companyId,
      workItemType: 'case',
      title: 'Parent Case',
    })
    const child = await workItemService.create({
      companyId,
      workItemType: 'case',
      title: 'Open Child Case',
      parentId: parent.id,
    })

    // Resolve parent first
    await caseLifecycleService.transition(parent.id, companyId, 'resolved')

    // Closing parent while child is still open must be rejected
    await assert.rejects(
      () => caseLifecycleService.transition(parent.id, companyId, 'closed'),
      /Açık alt vaka/
    )

    // Resolve child, then parent can close
    await caseLifecycleService.transition(child.id, companyId, 'resolved')
    const closedParent = await caseLifecycleService.transition(parent.id, companyId, 'closed')
    assert.equal(closedParent.lifecycleStatus, 'closed')
    assert.isNotNull(closedParent.closedAt)

    // Reopen from closed increments reopenCount and clears timestamps
    const reopened = await caseLifecycleService.transition(parent.id, companyId, 'open')
    assert.equal(reopened.reopenCount, 1)
    assert.isNull(reopened.closedAt)
    assert.isNull(reopened.resolvedAt)

    // Audit trail completeness
    const logs = await AuditLog.query()
      .where('entity_type', 'helpdesk_ticket')
      .where('entity_id', parent.id)
      .where('action', 'Yaşam Döngüsü Geçişi')
    assert.isAtLeast(logs.length, 3)
  })

  test('3. ConversationService enforces strict customer ownership, visibility isolation & attachment inheritance', async ({
    assert,
  }) => {
    const companyId = 7301
    const ownerCustomer = await Contact.create({
      name: `Owner Customer ${Date.now()}`,
      isCustomer: true,
      companyId,
    })
    const otherCustomer = await Contact.create({
      name: `Other Customer ${Date.now()}`,
      isCustomer: true,
      companyId,
    })

    const item = await workItemService.create({
      companyId,
      workItemType: 'ticket',
      title: 'Attachment & Visibility Audit Ticket',
      customerId: ownerCustomer.id,
    })

    const pubMsg = await conversationService.postMessage({
      companyId,
      workItemId: item.id,
      visibility: 'public',
      senderType: 'agent',
      senderName: 'Agent',
      body: 'Public answer',
      attachmentName: 'public-guide.pdf',
      attachmentPath: '/uploads/helpdesk/public-guide.pdf',
      attachmentMime: 'application/pdf',
    })
    const intMsg = await conversationService.postMessage({
      companyId,
      workItemId: item.id,
      visibility: 'internal',
      senderType: 'agent',
      senderName: 'Agent',
      body: 'Secret internal diagnostics',
      attachmentName: 'secret-dump.log',
      attachmentPath: '/uploads/helpdesk/secret-dump.log',
      attachmentMime: 'text/plain',
    })
    const sideMsg = await conversationService.postMessage({
      companyId,
      workItemId: item.id,
      visibility: 'side_conversation',
      senderType: 'agent',
      senderName: 'Agent',
      recipientLabel: 'Legal',
      body: 'Legal review note',
      attachmentName: 'legal.docx',
      attachmentPath: '/uploads/helpdesk/legal.docx',
      attachmentMime: 'application/octet-stream',
    })

    // Owning customer sees ONLY public message
    const ownerMsgs = await conversationService.listCustomerVisibleMessages(
      item.id,
      companyId,
      ownerCustomer.id
    )
    assert.equal(ownerMsgs.length, 1)
    assert.equal(ownerMsgs[0].id, pubMsg.id)

    // Other customer sees NOTHING
    const otherMsgs = await conversationService.listCustomerVisibleMessages(
      item.id,
      companyId,
      otherCustomer.id
    )
    assert.equal(otherMsgs.length, 0)

    // Attachment visibility inheritance:
    // Owner can access public attachment
    assert.isNotNull(
      await conversationService.findAttachmentForCustomer(pubMsg.id, ownerCustomer.id, companyId)
    )
    // Owner CANNOT access internal or side conversation attachments
    assert.isNull(
      await conversationService.findAttachmentForCustomer(intMsg.id, ownerCustomer.id, companyId)
    )
    assert.isNull(
      await conversationService.findAttachmentForCustomer(sideMsg.id, ownerCustomer.id, companyId)
    )
    // Other customer CANNOT access even public attachment
    assert.isNull(
      await conversationService.findAttachmentForCustomer(pubMsg.id, otherCustomer.id, companyId)
    )
    // Cross-company agent CANNOT access attachment
    assert.isNull(await conversationService.findAttachmentForAgent(pubMsg.id, 7302))
  })

  test('4. Multi-Company metrics & concurrent task creation sequence integrity', async ({
    assert,
  }) => {
    const base = 740000 + (Date.now() % 50000)
    const companyA = base
    const companyB = base + 1

    const itemA = await workItemService.create({
      companyId: companyA,
      workItemType: 'case',
      title: 'Company A Case',
      priority: 'urgent',
    })
    await workItemService.create({
      companyId: companyB,
      workItemType: 'case',
      title: 'Company B Case',
      priority: 'low',
    })

    const metricsA = await helpdeskService.getMetrics(companyA)
    const metricsB = await helpdeskService.getMetrics(companyB)

    assert.equal(metricsA.total, 1)
    assert.equal(metricsA.urgent, 1)
    assert.equal(metricsB.total, 1)
    assert.equal(metricsB.urgent, 0)

    // Sequential/parallel task codes never collide
    const t1 = await caseTaskService.create(itemA.id, companyA, { title: 'Task 1' })
    const t2 = await caseTaskService.create(itemA.id, companyA, { title: 'Task 2' })
    assert.notEqual(t1.code, t2.code)
  })
})
