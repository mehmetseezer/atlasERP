import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'new_account.create': { paramsTuple?: []; params?: {} }
    'new_account.store': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'session.store': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'apps.index': { paramsTuple?: []; params?: {} }
    'apps.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'apps.activate': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'apps.deactivate': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'settings.index': { paramsTuple?: []; params?: {} }
    'settings.general': { paramsTuple?: []; params?: {} }
    'settings.general.update': { paramsTuple?: []; params?: {} }
    'settings.audit_logs': { paramsTuple?: []; params?: {} }
    'contacts.settings.index': { paramsTuple?: []; params?: {} }
    'contacts.settings.update': { paramsTuple?: []; params?: {} }
    'contacts.index': { paramsTuple?: []; params?: {} }
    'contacts.create': { paramsTuple?: []; params?: {} }
    'contacts.store': { paramsTuple?: []; params?: {} }
    'contacts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.index': { paramsTuple?: []; params?: {} }
    'product.categories.create': { paramsTuple?: []; params?: {} }
    'product.categories.store': { paramsTuple?: []; params?: {} }
    'product.categories.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.index': { paramsTuple?: []; params?: {} }
    'product.create': { paramsTuple?: []; params?: {} }
    'product.store': { paramsTuple?: []; params?: {} }
    'product.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.settings.index': { paramsTuple?: []; params?: {} }
    'sales.settings.update': { paramsTuple?: []; params?: {} }
    'sales.index': { paramsTuple?: []; params?: {} }
    'sales.create': { paramsTuple?: []; params?: {} }
    'sales.store': { paramsTuple?: []; params?: {} }
    'sales.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.settings': { paramsTuple?: []; params?: {} }
    'purchase.settings.update': { paramsTuple?: []; params?: {} }
    'purchase.index': { paramsTuple?: []; params?: {} }
    'purchase.create': { paramsTuple?: []; params?: {} }
    'purchase.store': { paramsTuple?: []; params?: {} }
    'purchase.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.index': { paramsTuple?: []; params?: {} }
    'stock.movements': { paramsTuple?: []; params?: {} }
    'stock.movements.create': { paramsTuple?: []; params?: {} }
    'stock.movements.store': { paramsTuple?: []; params?: {} }
    'stock.locations.index': { paramsTuple?: []; params?: {} }
    'stock.locations.create': { paramsTuple?: []; params?: {} }
    'stock.locations.store': { paramsTuple?: []; params?: {} }
    'stock.locations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.locations.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.locations.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings': { paramsTuple?: []; params?: {} }
    'invoicing.settings.update': { paramsTuple?: []; params?: {} }
    'invoicing.overview': { paramsTuple?: []; params?: {} }
    'invoicing.invoices': { paramsTuple?: []; params?: {} }
    'invoicing.bills': { paramsTuple?: []; params?: {} }
    'invoicing.create': { paramsTuple?: []; params?: {} }
    'invoicing.store': { paramsTuple?: []; params?: {} }
    'invoicing.from_sales': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.from_purchase': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  GET: {
    'new_account.create': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'apps.index': { paramsTuple?: []; params?: {} }
    'apps.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'settings.index': { paramsTuple?: []; params?: {} }
    'settings.general': { paramsTuple?: []; params?: {} }
    'settings.audit_logs': { paramsTuple?: []; params?: {} }
    'contacts.settings.index': { paramsTuple?: []; params?: {} }
    'contacts.index': { paramsTuple?: []; params?: {} }
    'contacts.create': { paramsTuple?: []; params?: {} }
    'contacts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.index': { paramsTuple?: []; params?: {} }
    'product.categories.create': { paramsTuple?: []; params?: {} }
    'product.categories.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.index': { paramsTuple?: []; params?: {} }
    'product.create': { paramsTuple?: []; params?: {} }
    'product.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.settings.index': { paramsTuple?: []; params?: {} }
    'sales.index': { paramsTuple?: []; params?: {} }
    'sales.create': { paramsTuple?: []; params?: {} }
    'sales.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.settings': { paramsTuple?: []; params?: {} }
    'purchase.index': { paramsTuple?: []; params?: {} }
    'purchase.create': { paramsTuple?: []; params?: {} }
    'purchase.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.index': { paramsTuple?: []; params?: {} }
    'stock.movements': { paramsTuple?: []; params?: {} }
    'stock.movements.create': { paramsTuple?: []; params?: {} }
    'stock.locations.index': { paramsTuple?: []; params?: {} }
    'stock.locations.create': { paramsTuple?: []; params?: {} }
    'stock.locations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings': { paramsTuple?: []; params?: {} }
    'invoicing.overview': { paramsTuple?: []; params?: {} }
    'invoicing.invoices': { paramsTuple?: []; params?: {} }
    'invoicing.bills': { paramsTuple?: []; params?: {} }
    'invoicing.create': { paramsTuple?: []; params?: {} }
    'invoicing.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  HEAD: {
    'new_account.create': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'apps.index': { paramsTuple?: []; params?: {} }
    'apps.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'settings.index': { paramsTuple?: []; params?: {} }
    'settings.general': { paramsTuple?: []; params?: {} }
    'settings.audit_logs': { paramsTuple?: []; params?: {} }
    'contacts.settings.index': { paramsTuple?: []; params?: {} }
    'contacts.index': { paramsTuple?: []; params?: {} }
    'contacts.create': { paramsTuple?: []; params?: {} }
    'contacts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.index': { paramsTuple?: []; params?: {} }
    'product.categories.create': { paramsTuple?: []; params?: {} }
    'product.categories.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.index': { paramsTuple?: []; params?: {} }
    'product.create': { paramsTuple?: []; params?: {} }
    'product.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.settings.index': { paramsTuple?: []; params?: {} }
    'sales.index': { paramsTuple?: []; params?: {} }
    'sales.create': { paramsTuple?: []; params?: {} }
    'sales.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.settings': { paramsTuple?: []; params?: {} }
    'purchase.index': { paramsTuple?: []; params?: {} }
    'purchase.create': { paramsTuple?: []; params?: {} }
    'purchase.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.index': { paramsTuple?: []; params?: {} }
    'stock.movements': { paramsTuple?: []; params?: {} }
    'stock.movements.create': { paramsTuple?: []; params?: {} }
    'stock.locations.index': { paramsTuple?: []; params?: {} }
    'stock.locations.create': { paramsTuple?: []; params?: {} }
    'stock.locations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings': { paramsTuple?: []; params?: {} }
    'invoicing.overview': { paramsTuple?: []; params?: {} }
    'invoicing.invoices': { paramsTuple?: []; params?: {} }
    'invoicing.bills': { paramsTuple?: []; params?: {} }
    'invoicing.create': { paramsTuple?: []; params?: {} }
    'invoicing.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  POST: {
    'new_account.store': { paramsTuple?: []; params?: {} }
    'session.store': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
    'apps.activate': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'apps.deactivate': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'settings.general.update': { paramsTuple?: []; params?: {} }
    'contacts.settings.update': { paramsTuple?: []; params?: {} }
    'contacts.store': { paramsTuple?: []; params?: {} }
    'contacts.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.store': { paramsTuple?: []; params?: {} }
    'product.categories.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.store': { paramsTuple?: []; params?: {} }
    'product.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.settings.update': { paramsTuple?: []; params?: {} }
    'sales.store': { paramsTuple?: []; params?: {} }
    'sales.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.settings.update': { paramsTuple?: []; params?: {} }
    'purchase.store': { paramsTuple?: []; params?: {} }
    'purchase.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.movements.store': { paramsTuple?: []; params?: {} }
    'stock.locations.store': { paramsTuple?: []; params?: {} }
    'stock.locations.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.locations.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings.update': { paramsTuple?: []; params?: {} }
    'invoicing.store': { paramsTuple?: []; params?: {} }
    'invoicing.from_sales': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.from_purchase': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}