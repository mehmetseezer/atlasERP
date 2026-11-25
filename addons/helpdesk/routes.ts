import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const HelpdeskController = () => import('./controllers/helpdesk_controller.ts')

export default function () {
  router
    .get('/sla', [HelpdeskController, 'slaIndex'])
    .as('helpdesk.sla')
    .use(middleware.permission('helpdesk.sla.manage'))
  router
    .get('/settings', [HelpdeskController, 'settings'])
    .as('helpdesk.settings')
    .use(middleware.permission('helpdesk.sla.manage'))

  router
    .get('/', [HelpdeskController, 'index'])
    .as('helpdesk.index')
    .use(middleware.permission('helpdesk.ticket.view'))
  router
    .get('/create', [HelpdeskController, 'create'])
    .as('helpdesk.create')
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .post('/', [HelpdeskController, 'store'])
    .as('helpdesk.store')
    .use(middleware.permission('helpdesk.ticket.reply'))
  router
    .get('/:id', [HelpdeskController, 'show'])
    .as('helpdesk.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.view'))
  router
    .post('/:id', [HelpdeskController, 'update'])
    .as('helpdesk.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('helpdesk.ticket.reply'))
}
