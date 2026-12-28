import type { HttpRegistry, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import { GetPricelist, GetProduct, GetProductTemplate } from '../../contracts/index.ts'
import * as products from './controllers/products.controller.ts'
import * as variants from './controllers/variants.controller.ts'
import * as categories from './controllers/categories.controller.ts'
import * as attributes from './controllers/attributes.controller.ts'
import * as taxGroups from './controllers/tax-groups.controller.ts'
import * as pricelists from './controllers/pricelists.controller.ts'
import * as priceUpdate from './controllers/price-update.controller.ts'
import * as settingsPage from './controllers/settings.controller.ts'
import * as workspace from './controllers/workspace.controller.ts'
import * as transfer from './controllers/transfer.controller.ts'
import { GetBrand } from '../../contracts/brand.ts'
import * as brand from './controllers/brand.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'products.index': { mine: true },
  'variants.index': {},
  'categories.index': {},
  'attributes.index': {},
  'tax-groups.index': {},
  'pricelists.index': {},
  'brands.index': { mine: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'products.show': { type: 'product.template', read: GetProductTemplate, edit: 'product.product.update' },
  'variants.show': { type: 'product.variant', read: GetProduct, key: 'variantId', edit: 'product.product.update' },
  'pricelists.show': { type: 'product.pricelist', read: GetPricelist, edit: 'product.pricelist.manage' },
  'brands.show': { type: 'product.brand', read: GetBrand, edit: 'product.settings.manage' },
  // atlas:records
}

/** Ürün bilgileri ekranları: /product/... (Modül Kitapçığı product, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  const read = p('product.product.read')
  const create = p('product.product.create')
  const update = p('product.product.update')
  const settings = p('product.settings.manage')
  const remove = p('product.product.delete')
  const priceRead = p('product.pricelist.read')
  const priceManage = p('product.pricelist.manage')
  const exporting = p('product.product.export')
  const importing = p('product.product.import')
  type Method = 'GET' | 'POST'
  const routes: Array<[Method, string, string, RouteAccess, (typeof products)['index']]> = [
    ['GET', '/workspace', 'workspace.index', read, workspace.workspace],
    ['GET', '/products', 'products.index', read, products.index],
    ['GET', '/products/export', 'products.export', exporting, transfer.exportCsv],
    ['GET', '/products/import', 'products.import', importing, transfer.importForm],
    ['GET', '/products/import/template', 'products.import.template', importing, transfer.template],
    ['GET', '/services', 'products.services', read, products.services],
    ['GET', '/products/new', 'products.new', create, products.create],
    ['POST', '/products', 'products.store', create, products.store],
    ['GET', '/products/:id', 'products.show', read, products.show],
    ['POST', '/products/:id', 'products.update', update, products.update],
    ['GET', '/products/:id/delete', 'products.delete', remove, (ctx) => products.confirmDelete(ctx)],
    ['POST', '/products/:id/delete', 'products.destroy', remove, products.destroy],
    ['POST', '/products/:id/lifecycle', 'products.lifecycle', update, products.changeLifecycle],
    ['POST', '/products/:id/barcodes/internal', 'products.barcodes.internal', update, products.internalBarcode],
    ['POST', '/products/:id/prices', 'products.prices.store', priceManage, products.addPrice],
    ['POST', '/products/:id/prices/:childId/delete', 'products.prices.remove', priceManage, products.removePrice],
    ['POST', '/products/:id/attributes', 'products.attributes', update, products.setAttributes],
    ['POST', '/products/:id/variants', 'products.variants', update, products.generate],
    ['POST', '/products/:id/barcodes', 'products.barcodes.store', update, products.addBarcode],
    ['POST', '/products/:id/barcodes/:childId/delete', 'products.barcodes.remove', update, products.removeBarcode],
    ['POST', '/products/:id/conversions', 'products.conversions.store', update, products.addConversion],
    [
      'POST',
      '/products/:id/conversions/:childId/delete',
      'products.conversions.remove',
      update,
      products.removeConversion,
    ],
    ['POST', '/products/:id/images/:childId/first', 'products.images.first', update, products.firstImage],
    ['POST', '/products/:id/images/:childId/delete', 'products.images.remove', update, products.removeImage],
    ['GET', '/images/:id', 'images.file', read, products.image],
    ['GET', '/variants', 'variants.index', read, variants.index],
    ['GET', '/variants/:id', 'variants.show', read, variants.show],
    ['POST', '/variants/:id', 'variants.update', update, variants.update],
    ['GET', '/categories', 'categories.index', read, categories.index],
    ['GET', '/categories/new', 'categories.new', settings, categories.create],
    ['POST', '/categories', 'categories.store', settings, categories.store],
    ['GET', '/categories/:id', 'categories.show', read, categories.show],
    ['POST', '/categories/:id', 'categories.update', settings, categories.update],
    ['GET', '/attributes', 'attributes.index', read, attributes.index],
    ['GET', '/attributes/new', 'attributes.new', settings, attributes.create],
    ['POST', '/attributes', 'attributes.store', settings, attributes.store],
    ['GET', '/attributes/:id', 'attributes.show', read, attributes.show],
    ['POST', '/attributes/:id', 'attributes.update', settings, attributes.update],
    ['GET', '/tax-groups', 'tax-groups.index', read, taxGroups.index],
    ['GET', '/tax-groups/new', 'tax-groups.new', settings, taxGroups.create],
    ['POST', '/tax-groups', 'tax-groups.store', settings, taxGroups.store],
    ['GET', '/tax-groups/:id', 'tax-groups.show', read, taxGroups.show],
    ['POST', '/tax-groups/:id', 'tax-groups.update', settings, taxGroups.update],
    ['GET', '/pricelists', 'pricelists.index', priceRead, pricelists.index],
    ['GET', '/pricelists/new', 'pricelists.new', priceManage, pricelists.create],
    ['POST', '/pricelists', 'pricelists.store', priceManage, pricelists.store],
    ['GET', '/pricelists/:id', 'pricelists.show', priceRead, pricelists.show],
    ['POST', '/pricelists/:id', 'pricelists.update', priceManage, pricelists.update],
    ['POST', '/pricelists/:id/items', 'pricelists.items.store', priceManage, pricelists.saveItem],
    ['POST', '/pricelists/:id/items/:childId/delete', 'pricelists.items.remove', priceManage, pricelists.removeItem],
    ['GET', '/price-update', 'price-update.show', priceManage, priceUpdate.show],
    ['POST', '/price-update', 'price-update.apply', priceManage, priceUpdate.apply],
    ['GET', '/settings', 'settings.show', read, settingsPage.show],
    ['POST', '/settings', 'settings.update', settings, settingsPage.update],
    ['GET', '/brands', 'brands.index', p('product.product.read'), brand.index],
    ['GET', '/brands/new', 'brands.new', p('product.settings.manage'), brand.create],
    ['POST', '/brands', 'brands.store', p('product.settings.manage'), brand.store],
    ['GET', '/brands/:id', 'brands.show', p('product.product.read'), brand.show],
    ['POST', '/brands/:id', 'brands.update', p('product.settings.manage'), brand.update],
    ['GET', '/brands/:id/delete', 'brands.delete', p('product.settings.manage'), brand.confirmDelete],
    ['POST', '/brands/:id/delete', 'brands.destroy', p('product.settings.manage'), brand.destroy],
    // atlas:routes
  ]
  // /products/:id kalıbından önce bağlanmalı ("import" bir ürün kimliği sanılmasın).
  http.route({
    method: 'POST',
    path: '/products/import',
    name: 'products.import.store',
    access: importing,
    uploads: true,
    handle: transfer.importStore,
  })
  http.route({
    method: 'POST',
    path: '/products/:id/images',
    name: 'products.images.store',
    access: update,
    uploads: 'images',
    handle: products.addImage,
  })
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
