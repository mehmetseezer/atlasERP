import router from '@adonisjs/core/services/router'

const HelpdeskController = () => import('./controllers/helpdesk_controller.ts')

export default function () {
  router.get('/sla', [HelpdeskController, 'slaIndex']).as('helpdesk.sla')
  router.get('/settings', [HelpdeskController, 'settings']).as('helpdesk.settings')

  router.get('/', [HelpdeskController, 'index']).as('helpdesk.index')
  router.get('/create', [HelpdeskController, 'create']).as('helpdesk.create')
  router.post('/', [HelpdeskController, 'store']).as('helpdesk.store')
  router
    .get('/:id', [HelpdeskController, 'show'])
    .as('helpdesk.show')
    .where('id', router.matchers.number())
  router
    .post('/:id', [HelpdeskController, 'update'])
    .as('helpdesk.update')
    .where('id', router.matchers.number())
}
