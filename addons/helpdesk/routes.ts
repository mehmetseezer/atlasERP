import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const HelpdeskController = () => import('./controllers/helpdesk_controller.ts')
const CsmWorkspaceController = () => import('./controllers/csm_workspace_controller.ts')

export default function () {
  // ── SLA & Settings (Preserved Backward-Compatible Routes) ───────────────────
  router
    .get('/sla', [HelpdeskController, 'slaIndex'])
    .as('helpdesk.sla')
    .use(middleware.permission('helpdesk.sla.manage'))
  router
    .get('/settings', [HelpdeskController, 'settings'])
    .as('helpdesk.settings')
    .use(middleware.permission('helpdesk.sla.manage'))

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

  // ── Case Tasks & Followers Sub-Actions ──────────────────────────────────────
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
}
