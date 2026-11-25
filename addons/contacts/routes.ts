import router from '@adonisjs/core/services/router'

const ContactController = () => import('./controllers/contact_controller.ts')
const ContactSettingsController = () => import('./controllers/contact_settings_controller.ts')

export default function () {
  // ── Contacts Configuration (MUST be before /:id) ───────────────────────────
  router.get('/settings', [ContactSettingsController, 'index']).as('contacts.settings.index')
  router.post('/settings', [ContactSettingsController, 'update']).as('contacts.settings.update')

  // ── Contacts CRUD ──────────────────────────────────────────────────────────
  router.get('/', [ContactController, 'index']).as('contacts.index')
  router.get('/create', [ContactController, 'create']).as('contacts.create')
  router.post('/', [ContactController, 'store']).as('contacts.store')
  router
    .get('/:id', [ContactController, 'show'])
    .as('contacts.show')
    .where('id', router.matchers.number())
  router
    .get('/:id/statement', [ContactController, 'statement'])
    .as('contacts.statement')
    .where('id', router.matchers.number())
  router
    .get('/:id/statement/print', [ContactController, 'printStatement'])
    .as('contacts.statement.print')
    .where('id', router.matchers.number())
  router
    .post('/:id', [ContactController, 'update'])
    .as('contacts.update')
    .where('id', router.matchers.number())
  router
    .post('/:id/delete', [ContactController, 'destroy'])
    .as('contacts.destroy')
    .where('id', router.matchers.number())
}
