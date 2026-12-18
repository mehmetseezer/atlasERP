import type { HttpRegistry, RouteAccess } from '@atlas/sdk'
import * as products from './controllers/products.controller.ts'
import * as variants from './controllers/variants.controller.ts'
import * as categories from './controllers/categories.controller.ts'
import * as attributes from './controllers/attributes.controller.ts'

/** Ürün bilgileri ekranları: /product/... (Modül Kitapçığı product, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const read = { permission: 'product.product.read' }
  const create = { permission: 'product.product.create' }
  const update = { permission: 'product.product.update' }
  const settings = { permission: 'product.settings.manage' }
  type Method = 'GET' | 'POST'
  const routes: Array<[Method, string, string, RouteAccess, (typeof products)['index']]> = [
    ['GET', '/products', 'products.index', read, products.index],
    ['GET', '/services', 'products.services', read, products.services],
    ['GET', '/products/new', 'products.new', create, products.create],
    ['POST', '/products', 'products.store', create, products.store],
    ['GET', '/products/:id', 'products.show', read, products.show],
    ['POST', '/products/:id', 'products.update', update, products.update],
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
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
