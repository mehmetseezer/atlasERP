import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const HelpdeskController = () => import('./controllers/helpdesk_controller.ts')
const CsmWorkspaceController = () => import('./controllers/csm_workspace_controller.ts')
const CsmOperationsController = () => import('./controllers/csm_operations_controller.ts')

export default function () {
  // ── SLA & Settings (Preserved Backward-Compatible Routes) ───────────────────
  router
    .get('/sla', [HelpdeskController, 'slaIndex'])
    .as('helpdesk.sla')
    .use(middleware.permission('helpdesk.sla.manage'))
  router
    .post('/sla/policies', [CsmOperationsController, 'storeSlaPolicy'])
    .as('helpdesk.sla.policies.store')
    .use(middleware.permission('helpdesk.sla.manage'))
  router
    .post('/sla/ola-policies', [CsmOperationsController, 'storeOlaPolicy'])
    .as('helpdesk.ola.policies.store')
    .use(middleware.permission('helpdesk.sla.manage'))
  router
    .get('/settings', [HelpdeskController, 'settings'])
    .as('helpdesk.settings')
    .use(middleware.permission('helpdesk.sla.manage'))

  // ── Phase 2: Supervisor, Queues, Agents, Routing & Entitlements ─────────────
  router
    .get('/supervisor', [CsmOperationsController, 'supervisor'])
    .as('helpdesk.supervisor')
    .use(middleware.permission('helpdesk.supervisor.view'))

  router
    .get('/queues', [CsmOperationsController, 'queuesIndex'])
    .as('helpdesk.queues')
    .use(middleware.permission('helpdesk.queue.manage'))
  router
    .post('/queues', [CsmOperationsController, 'storeQueue'])
    .as('helpdesk.queues.store')
    .use(middleware.permission('helpdesk.queue.manage'))
  router
    .post('/queues/:queueId/members', [CsmOperationsController, 'addQueueMember'])
    .as('helpdesk.queues.members.store')
    .where('queueId', router.matchers.number())
    .use(middleware.permission('helpdesk.queue.manage'))
  router
    .post('/queues/:queueId/members/:agentId/delete', [
      CsmOperationsController,
      'removeQueueMember',
    ])
    .as('helpdesk.queues.members.destroy')
    .where('queueId', router.matchers.number())
    .where('agentId', router.matchers.number())
    .use(middleware.permission('helpdesk.queue.manage'))

  router
    .get('/agents', [CsmOperationsController, 'agentsIndex'])
    .as('helpdesk.agents')
    .use(middleware.permission('helpdesk.agent.manage'))
  router
    .post('/agents', [CsmOperationsController, 'storeAgent'])
    .as('helpdesk.agents.store')
    .use(middleware.permission('helpdesk.agent.manage'))
  router
    .post('/agents/:agentId/presence', [CsmOperationsController, 'updatePresence'])
    .as('helpdesk.agents.presence')
    .where('agentId', router.matchers.number())
    .use(middleware.permission('helpdesk.agent.manage'))

  router
    .get('/routing', [CsmOperationsController, 'routingIndex'])
    .as('helpdesk.routing')
    .use(middleware.permission('helpdesk.routing.manage'))
  router
    .post('/routing/rules', [CsmOperationsController, 'storeRoutingRule'])
    .as('helpdesk.routing.rules.store')
    .use(middleware.permission('helpdesk.routing.manage'))

  router
    .get('/entitlements', [CsmOperationsController, 'entitlementsIndex'])
    .as('helpdesk.entitlements')
    .use(middleware.permission('helpdesk.entitlement.manage'))
  router
    .post('/entitlements', [CsmOperationsController, 'storeEntitlement'])
    .as('helpdesk.entitlements.store')
    .use(middleware.permission('helpdesk.entitlement.manage'))

  // ── Phase 1 CSM Work Item Center (List + Drag & Drop Kanban) ────────────────
  router
    .get('/', [CsmWorkspaceController, 'index'])
    .as('helpdesk.index')
    .use(middleware.permission('helpdesk.ticket.view'))

  router
    .get('/workspace', [CsmWorkspaceController, 'workspace'])
    .as('helpdesk.workspace')
    .use(middleware.permission('helpdesk.ticket.view'))

  router
    .get('/create', [CsmWorkspaceController, 'create'])
    .as('helpdesk.create')
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .post('/', [CsmWorkspaceController, 'store'])
    .as('helpdesk.store')
    .use(middleware.permission('helpdesk.ticket.reply'))

  // ── Case Tasks, Followers & Attachments Sub-Actions ─────────────────────────
  router
    .post('/tasks/:taskId/status', [CsmWorkspaceController, 'updateTaskStatus'])
    .as('helpdesk.tasks.status')
    .where('taskId', router.matchers.number())
    .use(middleware.permission('helpdesk.task.manage'))
  router
    .post('/tasks/:taskId/delete', [CsmWorkspaceController, 'destroyTask'])
    .as('helpdesk.tasks.destroy')
    .where('taskId', router.matchers.number())
    .use(middleware.permission('helpdesk.task.manage'))
  router
    .post('/followers/:followerId/delete', [CsmWorkspaceController, 'removeFollower'])
    .as('helpdesk.followers.destroy')
    .where('followerId', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .get('/messages/:messageId/attachment', [CsmWorkspaceController, 'downloadAttachment'])
    .as('helpdesk.messages.attachment')
    .where('messageId', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.view'))

  // ── 3-Panel Agent Workspace & Work Item Operations (/:id) ───────────────────
  router
    .get('/:id', [CsmWorkspaceController, 'workspace'])
    .as('helpdesk.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.view'))
  router
    .post('/:id', [HelpdeskController, 'update'])
    .as('helpdesk.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .post('/:id/stage', [CsmWorkspaceController, 'moveStage'])
    .as('helpdesk.stage')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .post('/:id/lifecycle', [CsmWorkspaceController, 'transitionLifecycle'])
    .as('helpdesk.lifecycle')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .post('/:id/messages', [CsmWorkspaceController, 'postMessage'])
    .as('helpdesk.messages.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .post('/:id/tasks', [CsmWorkspaceController, 'storeTask'])
    .as('helpdesk.tasks.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.task.manage'))
  router
    .post('/:id/merge', [CsmWorkspaceController, 'merge'])
    .as('helpdesk.merge')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.case.merge'))
  router
    .post('/:id/properties', [CsmWorkspaceController, 'updateProperties'])
    .as('helpdesk.properties')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .post('/:id/followers', [CsmWorkspaceController, 'addFollower'])
    .as('helpdesk.followers.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))

  // ── Phase 2 Work Item Operational Actions (Queue Transfer, Route, Assign, SLA) ─
  router
    .post('/:id/transfer-queue', [CsmOperationsController, 'transferQueue'])
    .as('helpdesk.transfer_queue')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.queue.manage'))
  router
    .post('/:id/route', [CsmOperationsController, 'routeWorkItem'])
    .as('helpdesk.route')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.routing.manage'))
  router
    .post('/:id/assign', [CsmOperationsController, 'manualAssign'])
    .as('helpdesk.assign')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.routing.manage'))
  router
    .post('/:id/sla/pause', [CsmOperationsController, 'pauseSla'])
    .as('helpdesk.sla.pause')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .post('/:id/sla/resume', [CsmOperationsController, 'resumeSla'])
    .as('helpdesk.sla.resume')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))
}
