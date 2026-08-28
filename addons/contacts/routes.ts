import router from '@adonisjs/core/services/router'

const ContactController = () => import('./controllers/contact_controller.ts')
const ContactSettingsController = () => import('./controllers/contact_settings_controller.ts')

export default function () {
  router.get('/', [ContactController, 'index']).as('contacts.index')
  router.get('/create', [ContactController, 'create']).as('contacts.create')
  router.post('/', [ContactController, 'store']).as('contacts.store')
  router.get('/:id', [ContactController, 'show']).as('contacts.show')
  router.post('/:id', [ContactController, 'update']).as('contacts.update')
  router.post('/:id/delete', [ContactController, 'destroy']).as('contacts.destroy')

  // ── Contacts Configuration ─────────────────────────────────────────────────
  router.get('/settings', [ContactSettingsController, 'index']).as('contacts.settings.index')
  router.post('/settings', [ContactSettingsController, 'update']).as('contacts.settings.update')
}
