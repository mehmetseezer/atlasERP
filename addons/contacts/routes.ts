import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ContactController = () => import('./controllers/contact_controller.ts')
const ContactSettingsController = () => import('./controllers/contact_settings_controller.ts')

export default function () {
  // ── Contacts Configuration (MUST be before /:id) ───────────────────────────
  router
    .get('/settings', [ContactSettingsController, 'index'])
    .as('contacts.settings.index')
    .use(middleware.permission('contacts.view'))
  router
    .post('/settings', [ContactSettingsController, 'update'])
    .as('contacts.settings.update')
    .use(middleware.permission('contacts.edit'))

  // ── Contacts CRUD ──────────────────────────────────────────────────────────
  router
    .get('/', [ContactController, 'index'])
    .as('contacts.index')
    .use(middleware.permission('contacts.view'))
  router
    .get('/create', [ContactController, 'create'])
    .as('contacts.create')
    .use(middleware.permission('contacts.create'))
  router
    .post('/', [ContactController, 'store'])
    .as('contacts.store')
    .use(middleware.permission('contacts.create'))
  router
    .get('/:id', [ContactController, 'show'])
    .as('contacts.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.view'))
  router
    .get('/:id/statement', [ContactController, 'statement'])
    .as('contacts.statement')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.view'))
  router
    .get('/:id/statement/print', [ContactController, 'printStatement'])
    .as('contacts.statement.print')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.view'))
  router
    .post('/:id', [ContactController, 'update'])
    .as('contacts.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
  router
    .post('/:id/delete', [ContactController, 'destroy'])
    .as('contacts.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.delete'))
}
