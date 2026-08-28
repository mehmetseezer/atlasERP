import router from '@adonisjs/core/services/router'

const ProductController = () => import('./controllers/product_controller.ts')

export default function () {
  router.get('/', [ProductController, 'index']).as('product.index')
  router.get('/create', [ProductController, 'create']).as('product.create')
  router.post('/', [ProductController, 'store']).as('product.store')
  router.get('/:id', [ProductController, 'show']).as('product.show')
  router.post('/:id', [ProductController, 'update']).as('product.update')
  router.post('/:id/delete', [ProductController, 'destroy']).as('product.destroy')
}
