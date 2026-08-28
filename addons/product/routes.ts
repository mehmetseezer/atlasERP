import router from '@adonisjs/core/services/router'

const ProductController = () => import('./controllers/product_controller.ts')
const ProductCategoryController = () => import('./controllers/product_category_controller.ts')

export default function () {
  // ── Products CRUD ──────────────────────────────────────────────────────────
  router.get('/', [ProductController, 'index']).as('product.index')
  router.get('/create', [ProductController, 'create']).as('product.create')
  router.post('/', [ProductController, 'store']).as('product.store')
  router.get('/:id', [ProductController, 'show']).as('product.show')
  router.post('/:id', [ProductController, 'update']).as('product.update')
  router.post('/:id/delete', [ProductController, 'destroy']).as('product.destroy')

  // ── Categories Configuration CRUD ──────────────────────────────────────────
  router.get('/categories', [ProductCategoryController, 'index']).as('product.categories.index')
  router.get('/categories/create', [ProductCategoryController, 'create']).as('product.categories.create')
  router.post('/categories', [ProductCategoryController, 'store']).as('product.categories.store')
  router.get('/categories/:id', [ProductCategoryController, 'show']).as('product.categories.show')
  router.post('/categories/:id', [ProductCategoryController, 'update']).as('product.categories.update')
  router.post('/categories/:id/delete', [ProductCategoryController, 'destroy']).as('product.categories.destroy')
}
