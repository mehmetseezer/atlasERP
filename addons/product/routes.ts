import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ProductController = () => import('./controllers/product_controller.ts')
const ProductCategoryController = () => import('./controllers/product_category_controller.ts')
const ProductSettingsController = () => import('./controllers/product_settings_controller.ts')
const ProductEnterpriseController = () => import('./controllers/product_enterprise_controller.ts')
const ProductPimController = () => import('./controllers/product_pim_controller.ts')

export default function () {
  // ── Product Settings, Attributes & Pricelists (Odoo Modülü) ───────────────
  router
    .get('/settings', [ProductSettingsController, 'index'])
    .as('product.settings.index')
    .use(middleware.permission('product.view'))
  router
    .post('/settings', [ProductSettingsController, 'update'])
    .as('product.settings.update')
    .use(middleware.permission('product.price.edit'))

  // 🏷️ Fiyat Listeleri (Full CRUD: List, Create, Edit/Toggle, Delete + Rules Create/Delete)
  router
    .get('/pricelists', [ProductSettingsController, 'pricelists'])
    .as('product.pricelists.index')
    .use(middleware.permission('product.view'))
  router
    .post('/settings/pricelists', [ProductSettingsController, 'storePricelist'])
    .as('product.settings.pricelists.store')
    .use(middleware.permission('product.price.edit'))
  router
    .post('/settings/pricelists/:id', [ProductSettingsController, 'updatePricelist'])
    .as('product.settings.pricelists.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.price.edit'))
  router
    .post('/settings/pricelists/items', [ProductSettingsController, 'storePricelistItem'])
    .as('product.settings.pricelists.items.store')
    .use(middleware.permission('product.price.edit'))
  router
    .post('/settings/pricelists/items/:itemId/delete', [
      ProductSettingsController,
      'deletePricelistItem',
    ])
    .as('product.settings.pricelists.items.delete')
    .where('itemId', router.matchers.number())
    .use(middleware.permission('product.price.edit'))
  router
    .post('/settings/pricelists/:id/delete', [ProductSettingsController, 'deletePricelist'])
    .as('product.settings.pricelists.delete')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.price.edit'))

  // 🎨 Nitelikler & Özellikler (Full CRUD: Attribute Create/Edit/Delete + Value Create/Edit/Delete)
  router
    .get('/attributes', [ProductSettingsController, 'attributes'])
    .as('product.attributes.index')
    .use(middleware.permission('product.view'))
  router
    .post('/settings/attributes', [ProductSettingsController, 'storeAttribute'])
    .as('product.settings.attributes.store')
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/:id', [ProductSettingsController, 'updateAttribute'])
    .as('product.settings.attributes.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/values', [ProductSettingsController, 'storeAttributeValue'])
    .as('product.settings.attributes.values.store')
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/values/:valId', [ProductSettingsController, 'updateAttributeValue'])
    .as('product.settings.attributes.values.update')
    .where('valId', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/values/:valId/delete', [
      ProductSettingsController,
      'deleteAttributeValue',
    ])
    .as('product.settings.attributes.values.delete')
    .where('valId', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/:id/delete', [ProductSettingsController, 'deleteAttribute'])
    .as('product.settings.attributes.delete')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))

  // 🔀 Ürün Varyantları Listesi & Hızlı İşlemler
  router
    .get('/variants', [ProductController, 'variants'])
    .as('product.variants.index')
    .use(middleware.permission('product.view'))
  router
    .post('/variants/:id', [ProductController, 'updateVariant'])
    .as('product.variants.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/variants/:id/delete', [ProductController, 'destroyVariant'])
    .as('product.variants.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/:id/variants/generate', [ProductController, 'generateVariants'])
    .as('product.variants.generate')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/:id/variants/add', [ProductController, 'addVariant'])
    .as('product.variants.add')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))

  // ── Categories Configuration CRUD ──────────────────────────────────────────
  router
    .get('/categories', [ProductCategoryController, 'index'])
    .as('product.categories.index')
    .use(middleware.permission('product.view'))
  router
    .get('/categories/create', [ProductCategoryController, 'create'])
    .as('product.categories.create')
    .use(middleware.permission('product.create'))
  router
    .post('/categories', [ProductCategoryController, 'store'])
    .as('product.categories.store')
    .use(middleware.permission('product.create'))
  router
    .get('/categories/:id', [ProductCategoryController, 'show'])
    .as('product.categories.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.view'))
  router
    .get('/categories/:id/edit', [ProductCategoryController, 'show'])
    .as('product.categories.edit')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/categories/:id', [ProductCategoryController, 'update'])
    .as('product.categories.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/categories/:id/delete', [ProductCategoryController, 'destroy'])
    .as('product.categories.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))

  // 📊 Enterprise Product Hub Governance Dashboard, Global Hubs & Versioned REST API
  router
    .get('/dashboard', [ProductPimController, 'dashboard'])
    .as('product.dashboard')
    .use(middleware.permission('product.view'))
  router
    .get('/revisions', [ProductPimController, 'revisionsHub'])
    .as('product.revisions.hub')
    .use(middleware.permission('product.view'))
  router
    .get('/suppliers', [ProductPimController, 'suppliersCatalog'])
    .as('product.suppliers.catalog')
    .use(middleware.permission('product.view'))
  router
    .get('/api/v1/search', [ProductPimController, 'apiSearch'])
    .as('product.api.search')
    .use(middleware.permission('product.view'))
  router
    .get('/api/v1/:id/quality', [ProductPimController, 'apiQuality'])
    .as('product.api.quality')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.view'))

  // 🔄 PLM Lifecycle, Engineering Revisions (ECM), Product Relations & Channels
  router
    .post('/:id/lifecycle', [ProductPimController, 'transitionLifecycle'])
    .as('product.lifecycle.transition')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/revisions', [ProductPimController, 'storeRevision'])
    .as('product.revisions.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/revisions/:revId/approve', [ProductPimController, 'approveRevision'])
    .as('product.revisions.approve')
    .where('id', router.matchers.number())
    .where('revId', router.matchers.number())
    .use(middleware.permission('product.price.edit'))
  router
    .post('/:id/relations', [ProductPimController, 'storeRelation'])
    .as('product.relations.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/relations/:relId/delete', [ProductPimController, 'destroyRelation'])
    .as('product.relations.destroy')
    .where('id', router.matchers.number())
    .where('relId', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/channels', [ProductPimController, 'saveChannels'])
    .as('product.channels.save')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))

  // 📏 Ölçü Birimleri (UoM) & Kategoriler (Full CRUD)
  router
    .get('/uoms', [ProductEnterpriseController, 'uoms'])
    .as('product.uoms.index')
    .use(middleware.permission('product.view'))
  router
    .post('/uoms', [ProductEnterpriseController, 'storeUom'])
    .as('product.uoms.store')
    .use(middleware.permission('product.create'))
  router
    .post('/uoms/categories', [ProductEnterpriseController, 'storeUomCategory'])
    .as('product.uoms.categories.store')
    .use(middleware.permission('product.create'))
  router
    .post('/uoms/:id', [ProductEnterpriseController, 'updateUom'])
    .as('product.uoms.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/uoms/:id/delete', [ProductEnterpriseController, 'destroyUom'])
    .as('product.uoms.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))

  // 🏭 Tedarikçi Fiyat Listeleri & Çoklu Barkod (SAP MM / Odoo Master)
  router
    .post('/:id/suppliers', [ProductEnterpriseController, 'storeSupplierInfo'])
    .as('product.suppliers.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/suppliers/:infoId/delete', [ProductEnterpriseController, 'destroySupplierInfo'])
    .as('product.suppliers.destroy')
    .where('id', router.matchers.number())
    .where('infoId', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/barcodes', [ProductEnterpriseController, 'storeBarcode'])
    .as('product.barcodes.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/barcodes/:barcodeId/delete', [ProductEnterpriseController, 'destroyBarcode'])
    .as('product.barcodes.destroy')
    .where('id', router.matchers.number())
    .where('barcodeId', router.matchers.number())
    .use(middleware.permission('product.create'))

  // ── Products CRUD ──────────────────────────────────────────────────────────
  router
    .get('/', [ProductController, 'index'])
    .as('product.index')
    .use(middleware.permission('product.view'))
  router
    .get('/create', [ProductController, 'create'])
    .as('product.create')
    .use(middleware.permission('product.create'))
  router
    .post('/', [ProductController, 'store'])
    .as('product.store')
    .use(middleware.permission('product.create'))
  router
    .get('/:id', [ProductController, 'show'])
    .as('product.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.view'))
  router
    .post('/:id', [ProductController, 'update'])
    .as('product.update')
    .where('id', router.matchers.number())
    .use(middleware.permission(['product.create', 'product.price.edit']))
  router
    .post('/:id/delete', [ProductController, 'destroy'])
    .as('product.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
}
