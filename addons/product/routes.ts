import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ProductCatalogController = () => import('./controllers/product_catalog_controller.ts')
const ProductGovernanceController = () => import('./controllers/product_governance_controller.ts')
const ProductConfigController = () => import('./controllers/product_config_controller.ts')
const ProductVariantController = () => import('./controllers/product_variant_controller.ts')

export default function () {
  // ── 1. Overview, Governance Hubs & Versioned REST API ─────────────────────
  router
    .get('/dashboard', [ProductGovernanceController, 'dashboard'])
    .as('product.dashboard')
    .use(middleware.permission('product.view'))
  router
    .get('/revisions', [ProductGovernanceController, 'revisionsHub'])
    .as('product.revisions.hub')
    .use(middleware.permission('product.view'))
  router
    .get('/suppliers', [ProductGovernanceController, 'suppliersCatalog'])
    .as('product.suppliers.catalog')
    .use(middleware.permission('product.view'))
  router
    .get('/api/v1/search', [ProductGovernanceController, 'apiSearch'])
    .as('product.api.search')
    .use(middleware.permission('product.view'))
  router
    .get('/api/v1/:id/quality', [ProductGovernanceController, 'apiQuality'])
    .as('product.api.quality')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.view'))

  // ── 2. Enterprise Parameters (/product/settings) ──────────────────────────
  router
    .get('/settings', [ProductConfigController, 'settings'])
    .as('product.settings.index')
    .use(middleware.permission('product.view'))
  router
    .post('/settings', [ProductConfigController, 'updateSettings'])
    .as('product.settings.update')
    .use(middleware.permission('product.price.edit'))

  // ── 3. Product Item Templates (/product/templates) ────────────────────────
  router
    .get('/templates', [ProductConfigController, 'templates'])
    .as('product.templates.index')
    .use(middleware.permission('product.view'))
  router
    .post('/templates', [ProductConfigController, 'storeTemplate'])
    .as('product.templates.store')
    .use(middleware.permission('product.create'))
  router
    .post('/templates/:id', [ProductConfigController, 'updateTemplate'])
    .as('product.templates.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/templates/:id/delete', [ProductConfigController, 'destroyTemplate'])
    .as('product.templates.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))

  // ── 4. Categories & Taxonomy (/product/categories) ────────────────────────
  router
    .get('/categories', [ProductConfigController, 'categories'])
    .as('product.categories.index')
    .use(middleware.permission('product.view'))
  router
    .get('/categories/create', [ProductConfigController, 'createCategory'])
    .as('product.categories.create')
    .use(middleware.permission('product.create'))
  router
    .post('/categories', [ProductConfigController, 'storeCategory'])
    .as('product.categories.store')
    .use(middleware.permission('product.create'))
  router
    .get('/categories/:id', [ProductConfigController, 'showCategory'])
    .as('product.categories.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.view'))
  router
    .post('/categories/:id', [ProductConfigController, 'updateCategory'])
    .as('product.categories.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/categories/:id/delete', [ProductConfigController, 'destroyCategory'])
    .as('product.categories.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))

  // ── 5. Typed Attributes & Values (/product/attributes) ────────────────────
  router
    .get('/attributes', [ProductConfigController, 'attributes'])
    .as('product.attributes.index')
    .use(middleware.permission('product.view'))
  router
    .post('/settings/attributes', [ProductConfigController, 'storeAttribute'])
    .as('product.settings.attributes.store')
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/:id', [ProductConfigController, 'updateAttribute'])
    .as('product.settings.attributes.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/values', [ProductConfigController, 'storeAttributeValue'])
    .as('product.settings.attributes.values.store')
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/values/:valId', [ProductConfigController, 'updateAttributeValue'])
    .as('product.settings.attributes.values.update')
    .where('valId', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/values/:valId/delete', [
      ProductConfigController,
      'deleteAttributeValue',
    ])
    .as('product.settings.attributes.values.delete')
    .where('valId', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/settings/attributes/:id/delete', [ProductConfigController, 'deleteAttribute'])
    .as('product.settings.attributes.delete')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))

  // ── 6. Pricelists & Discount Rules (/product/pricelists) ──────────────────
  router
    .get('/pricelists', [ProductConfigController, 'pricelists'])
    .as('product.pricelists.index')
    .use(middleware.permission('product.view'))
  router
    .post('/settings/pricelists', [ProductConfigController, 'storePricelist'])
    .as('product.settings.pricelists.store')
    .use(middleware.permission('product.price.edit'))
  router
    .post('/settings/pricelists/:id', [ProductConfigController, 'updatePricelist'])
    .as('product.settings.pricelists.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.price.edit'))
  router
    .post('/settings/pricelists/items', [ProductConfigController, 'storePricelistItem'])
    .as('product.settings.pricelists.items.store')
    .use(middleware.permission('product.price.edit'))
  router
    .post('/settings/pricelists/items/:itemId/delete', [
      ProductConfigController,
      'deletePricelistItem',
    ])
    .as('product.settings.pricelists.items.delete')
    .where('itemId', router.matchers.number())
    .use(middleware.permission('product.price.edit'))
  router
    .post('/settings/pricelists/:id/delete', [ProductConfigController, 'deletePricelist'])
    .as('product.settings.pricelists.delete')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.price.edit'))

  // ── 7. Units of Measure (/product/uoms) ───────────────────────────────────
  router
    .get('/uoms', [ProductConfigController, 'uoms'])
    .as('product.uoms.index')
    .use(middleware.permission('product.view'))
  router
    .post('/uoms', [ProductConfigController, 'storeUom'])
    .as('product.uoms.store')
    .use(middleware.permission('product.create'))
  router
    .post('/uoms/categories', [ProductConfigController, 'storeUomCategory'])
    .as('product.uoms.categories.store')
    .use(middleware.permission('product.create'))
  router
    .post('/uoms/:id', [ProductConfigController, 'updateUom'])
    .as('product.uoms.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/uoms/:id/delete', [ProductConfigController, 'destroyUom'])
    .as('product.uoms.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))

  // ── 8. Variants Matrix (/product/variants) ────────────────────────────────
  router
    .get('/variants', [ProductVariantController, 'index'])
    .as('product.variants.index')
    .use(middleware.permission('product.view'))
  router
    .post('/variants/:id', [ProductVariantController, 'update'])
    .as('product.variants.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/variants/:id/delete', [ProductVariantController, 'destroy'])
    .as('product.variants.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/:id/variants/generate', [ProductVariantController, 'generate'])
    .as('product.variants.generate')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))
  router
    .post('/:id/variants/add', [ProductVariantController, 'add'])
    .as('product.variants.add')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.variant.manage'))

  // ── 9. Product-Level Sub-Resources (Media, Releases, Specs, Suppliers, Barcodes, PLM) ─
  router
    .post('/:id/image', [ProductCatalogController, 'uploadImage'])
    .as('product.image.upload')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/image/delete', [ProductCatalogController, 'removeImage'])
    .as('product.image.remove')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/releases', [ProductCatalogController, 'upsertRelease'])
    .as('product.releases.upsert')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/releases/:releaseId/delete', [ProductCatalogController, 'destroyRelease'])
    .as('product.releases.destroy')
    .where('id', router.matchers.number())
    .where('releaseId', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/specs', [ProductCatalogController, 'storeSpec'])
    .as('product.specs.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/specs/:entryId/delete', [ProductCatalogController, 'destroySpec'])
    .as('product.specs.destroy')
    .where('id', router.matchers.number())
    .where('entryId', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/suppliers', [ProductCatalogController, 'storeSupplierInfo'])
    .as('product.suppliers.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/suppliers/:infoId/delete', [ProductCatalogController, 'destroySupplierInfo'])
    .as('product.suppliers.destroy')
    .where('id', router.matchers.number())
    .where('infoId', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/barcodes', [ProductCatalogController, 'storeBarcode'])
    .as('product.barcodes.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/barcodes/:barcodeId/delete', [ProductCatalogController, 'destroyBarcode'])
    .as('product.barcodes.destroy')
    .where('id', router.matchers.number())
    .where('barcodeId', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/lifecycle', [ProductGovernanceController, 'transitionLifecycle'])
    .as('product.lifecycle.transition')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/revisions', [ProductGovernanceController, 'storeRevision'])
    .as('product.revisions.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/revisions/:revId/approve', [ProductGovernanceController, 'approveRevision'])
    .as('product.revisions.approve')
    .where('id', router.matchers.number())
    .where('revId', router.matchers.number())
    .use(middleware.permission('product.price.edit'))
  router
    .post('/:id/relations', [ProductGovernanceController, 'storeRelation'])
    .as('product.relations.store')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/relations/:relId/delete', [ProductGovernanceController, 'destroyRelation'])
    .as('product.relations.destroy')
    .where('id', router.matchers.number())
    .where('relId', router.matchers.number())
    .use(middleware.permission('product.create'))
  router
    .post('/:id/channels', [ProductGovernanceController, 'saveChannels'])
    .as('product.channels.save')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))

  // ── 10. Core Product Master CRUD ──────────────────────────────────────────
  router
    .get('/', [ProductCatalogController, 'index'])
    .as('product.index')
    .use(middleware.permission('product.view'))
  router
    .get('/create', [ProductCatalogController, 'create'])
    .as('product.create')
    .use(middleware.permission('product.create'))
  router
    .post('/', [ProductCatalogController, 'store'])
    .as('product.store')
    .use(middleware.permission('product.create'))
  router
    .get('/:id', [ProductCatalogController, 'show'])
    .as('product.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.view'))
  router
    .post('/:id', [ProductCatalogController, 'update'])
    .as('product.update')
    .where('id', router.matchers.number())
    .use(middleware.permission(['product.create', 'product.price.edit']))
  router
    .post('/:id/delete', [ProductCatalogController, 'destroy'])
    .as('product.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('product.create'))
}
