/**
 * Product Addon — Route Definitions
 */

import router from '@adonisjs/core/services/router'

const ProductController = () => import('./controllers/product_controller.ts')

export default function () {
  router.get('/', [ProductController, 'index']).as('product.index')
  router.get('/create', [ProductController, 'create']).as('product.create')
  router.get('/:id', [ProductController, 'show']).as('product.show')
}
