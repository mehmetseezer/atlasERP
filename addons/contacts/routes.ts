import router from '@adonisjs/core/services/router'

const ContactController = () => import('./controllers/contact_controller.ts')

export default function () {
  router.get('/', [ContactController, 'index']).as('contacts.index')
  router.get('/create', [ContactController, 'create']).as('contacts.create')
  router.post('/', [ContactController, 'store']).as('contacts.store')
  router.get('/:id', [ContactController, 'show']).as('contacts.show')
  router.post('/:id', [ContactController, 'update']).as('contacts.update')
  router.post('/:id/delete', [ContactController, 'destroy']).as('contacts.destroy')
}
