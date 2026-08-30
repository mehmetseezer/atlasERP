import router from '@adonisjs/core/services/router'

const ProductController = () => import('./controllers/product_controller.ts')
const ProductCategoryController = () => import('./controllers/product_category_controller.ts')
const ProductSettingsController = () => import('./controllers/product_settings_controller.ts')

export default function () {
  // ── Product Settings, Attributes & Pricelists ─────────────────────────────
  router.get('/settings', [ProductSettingsController, 'index']).as('product.settings.index')
  router.post('/settings', [ProductSettingsController, 'update']).as('product.settings.update')
  router.post('/settings/pricelists', [ProductSettingsController, 'storePricelist']).as('product.settings.pricelists.store')
  router.post('/settings/pricelists/items', [ProductSettingsController, 'storePricelistItem']).as('product.settings.pricelists.items.store')
  router.post('/settings/pricelists/:id/delete', [ProductSettingsController, 'deletePricelist']).as('product.settings.pricelists.delete')
  router.post('/settings/attributes', [ProductSettingsController, 'storeAttribute']).as('product.settings.attributes.store')
  router.post('/settings/attributes/values', [ProductSettingsController, 'storeAttributeValue']).as('product.settings.attributes.values.store')
  router.post('/settings/attributes/:id/delete', [ProductSettingsController, 'deleteAttribute']).as('product.settings.attributes.delete')

  // ── Categories Configuration CRUD (MUST be before /:id) ───────────────────
  router.get('/categories', [ProductCategoryController, 'index']).as('product.categories.index')
  router.get('/categories/create', [ProductCategoryController, 'create']).as('product.categories.create')
  router.post('/categories', [ProductCategoryController, 'store']).as('product.categories.store')
  router.get('/categories/:id', [ProductCategoryController, 'show']).as('product.categories.show')
  router.get('/categories/:id/edit', [ProductCategoryController, 'show']).as('product.categories.edit')
  router.post('/categories/:id', [ProductCategoryController, 'update']).as('product.categories.update')
  router.post('/categories/:id/delete', [ProductCategoryController, 'destroy']).as('product.categories.destroy')

  // ── Products CRUD ──────────────────────────────────────────────────────────
  router.get('/', [ProductController, 'index']).as('product.index')
  router.get('/create', [ProductController, 'create']).as('product.create')
  router.post('/', [ProductController, 'store']).as('product.store')
  router.get('/:id', [ProductController, 'show']).as('product.show')
  router.post('/:id', [ProductController, 'update']).as('product.update')
  router.post('/:id/delete', [ProductController, 'destroy']).as('product.destroy')
}

