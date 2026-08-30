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
    'contacts.statement': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.statement.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.index': { paramsTuple?: []; params?: {} }
    'product.settings.update': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.store': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.items.store': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.attributes.store': { paramsTuple?: []; params?: {} }
    'product.settings.attributes.values.store': { paramsTuple?: []; params?: {} }
    'product.settings.attributes.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.index': { paramsTuple?: []; params?: {} }
    'product.categories.create': { paramsTuple?: []; params?: {} }
    'product.categories.store': { paramsTuple?: []; params?: {} }
    'product.categories.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'crm.settings': { paramsTuple?: []; params?: {} }
    'crm.settings.update': { paramsTuple?: []; params?: {} }
    'crm.pipeline': { paramsTuple?: []; params?: {} }
    'crm.index': { paramsTuple?: []; params?: {} }
    'crm.create': { paramsTuple?: []; params?: {} }
    'crm.store': { paramsTuple?: []; params?: {} }
    'crm.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.convert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.settings': { paramsTuple?: []; params?: {} }
    'purchase.settings.update': { paramsTuple?: []; params?: {} }
    'purchase.index': { paramsTuple?: []; params?: {} }
    'purchase.create': { paramsTuple?: []; params?: {} }
    'purchase.store': { paramsTuple?: []; params?: {} }
    'purchase.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.settings.index': { paramsTuple?: []; params?: {} }
    'stock.settings.update': { paramsTuple?: []; params?: {} }
    'stock.index': { paramsTuple?: []; params?: {} }
    'stock.movements': { paramsTuple?: []; params?: {} }
    'stock.movements.create': { paramsTuple?: []; params?: {} }
    'stock.movements.store': { paramsTuple?: []; params?: {} }
    'stock.adjustments': { paramsTuple?: []; params?: {} }
    'stock.adjustments.apply': { paramsTuple?: []; params?: {} }
    'stock.lots': { paramsTuple?: []; params?: {} }
    'stock.lots.store': { paramsTuple?: []; params?: {} }
    'stock.orderpoints': { paramsTuple?: []; params?: {} }
    'stock.orderpoints.store': { paramsTuple?: []; params?: {} }
    'stock.orderpoints.run': { paramsTuple?: []; params?: {} }
    'stock.orderpoints.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'accounting.chart': { paramsTuple?: []; params?: {} }
    'accounting.chart.store': { paramsTuple?: []; params?: {} }
    'accounting.journals.index': { paramsTuple?: []; params?: {} }
    'accounting.journals.create': { paramsTuple?: []; params?: {} }
    'accounting.journals.store': { paramsTuple?: []; params?: {} }
    'accounting.journals.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'accounting.reports.trial_balance': { paramsTuple?: []; params?: {} }
    'accounting.reports.balance_sheet': { paramsTuple?: []; params?: {} }
    'accounting.reports.income_statement': { paramsTuple?: []; params?: {} }
    'invoicing.from_sales': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.from_purchase': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.settings': { paramsTuple?: []; params?: {} }
    'mrp.settings.update': { paramsTuple?: []; params?: {} }
    'mrp.overview': { paramsTuple?: []; params?: {} }
    'mrp.boms.index': { paramsTuple?: []; params?: {} }
    'mrp.boms.create': { paramsTuple?: []; params?: {} }
    'mrp.boms.store': { paramsTuple?: []; params?: {} }
    'mrp.boms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.workcenters.index': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.store': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.index': { paramsTuple?: []; params?: {} }
    'mrp.orders.create': { paramsTuple?: []; params?: {} }
    'mrp.orders.store': { paramsTuple?: []; params?: {} }
    'mrp.orders.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.produce': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.settings': { paramsTuple?: []; params?: {} }
    'hr.settings.update': { paramsTuple?: []; params?: {} }
    'hr.overview': { paramsTuple?: []; params?: {} }
    'hr.employees.create': { paramsTuple?: []; params?: {} }
    'hr.employees.store': { paramsTuple?: []; params?: {} }
    'hr.employees.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.employees.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.employees.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.leaves.index': { paramsTuple?: []; params?: {} }
    'hr.leaves.create': { paramsTuple?: []; params?: {} }
    'hr.leaves.store': { paramsTuple?: []; params?: {} }
    'hr.leaves.approve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.leaves.reject': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.departments.index': { paramsTuple?: []; params?: {} }
    'hr.departments.store': { paramsTuple?: []; params?: {} }
    'hr.departments.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.settings': { paramsTuple?: []; params?: {} }
    'project.settings.update': { paramsTuple?: []; params?: {} }
    'project.index': { paramsTuple?: []; params?: {} }
    'project.create': { paramsTuple?: []; params?: {} }
    'project.store': { paramsTuple?: []; params?: {} }
    'project.tasks': { paramsTuple?: []; params?: {} }
    'project.tasks.store': { paramsTuple?: []; params?: {} }
    'project.tasks.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.tasks.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.timesheets': { paramsTuple?: []; params?: {} }
    'project.timesheets.store': { paramsTuple?: []; params?: {} }
    'project.timesheets.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'helpdesk.sla': { paramsTuple?: []; params?: {} }
    'helpdesk.settings': { paramsTuple?: []; params?: {} }
    'helpdesk.index': { paramsTuple?: []; params?: {} }
    'helpdesk.create': { paramsTuple?: []; params?: {} }
    'helpdesk.store': { paramsTuple?: []; params?: {} }
    'helpdesk.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'helpdesk.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'contacts.statement': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.statement.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.index': { paramsTuple?: []; params?: {} }
    'product.categories.index': { paramsTuple?: []; params?: {} }
    'product.categories.create': { paramsTuple?: []; params?: {} }
    'product.categories.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.index': { paramsTuple?: []; params?: {} }
    'product.create': { paramsTuple?: []; params?: {} }
    'product.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.settings.index': { paramsTuple?: []; params?: {} }
    'sales.index': { paramsTuple?: []; params?: {} }
    'sales.create': { paramsTuple?: []; params?: {} }
    'sales.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.settings': { paramsTuple?: []; params?: {} }
    'crm.pipeline': { paramsTuple?: []; params?: {} }
    'crm.index': { paramsTuple?: []; params?: {} }
    'crm.create': { paramsTuple?: []; params?: {} }
    'crm.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.settings': { paramsTuple?: []; params?: {} }
    'purchase.index': { paramsTuple?: []; params?: {} }
    'purchase.create': { paramsTuple?: []; params?: {} }
    'purchase.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.settings.index': { paramsTuple?: []; params?: {} }
    'stock.index': { paramsTuple?: []; params?: {} }
    'stock.movements': { paramsTuple?: []; params?: {} }
    'stock.movements.create': { paramsTuple?: []; params?: {} }
    'stock.adjustments': { paramsTuple?: []; params?: {} }
    'stock.lots': { paramsTuple?: []; params?: {} }
    'stock.orderpoints': { paramsTuple?: []; params?: {} }
    'stock.locations.index': { paramsTuple?: []; params?: {} }
    'stock.locations.create': { paramsTuple?: []; params?: {} }
    'stock.locations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings': { paramsTuple?: []; params?: {} }
    'invoicing.overview': { paramsTuple?: []; params?: {} }
    'invoicing.invoices': { paramsTuple?: []; params?: {} }
    'invoicing.bills': { paramsTuple?: []; params?: {} }
    'invoicing.create': { paramsTuple?: []; params?: {} }
    'accounting.chart': { paramsTuple?: []; params?: {} }
    'accounting.journals.index': { paramsTuple?: []; params?: {} }
    'accounting.journals.create': { paramsTuple?: []; params?: {} }
    'accounting.journals.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'accounting.reports.trial_balance': { paramsTuple?: []; params?: {} }
    'accounting.reports.balance_sheet': { paramsTuple?: []; params?: {} }
    'accounting.reports.income_statement': { paramsTuple?: []; params?: {} }
    'invoicing.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.settings': { paramsTuple?: []; params?: {} }
    'mrp.overview': { paramsTuple?: []; params?: {} }
    'mrp.boms.index': { paramsTuple?: []; params?: {} }
    'mrp.boms.create': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.index': { paramsTuple?: []; params?: {} }
    'mrp.orders.index': { paramsTuple?: []; params?: {} }
    'mrp.orders.create': { paramsTuple?: []; params?: {} }
    'mrp.orders.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.settings': { paramsTuple?: []; params?: {} }
    'hr.overview': { paramsTuple?: []; params?: {} }
    'hr.employees.create': { paramsTuple?: []; params?: {} }
    'hr.employees.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.leaves.index': { paramsTuple?: []; params?: {} }
    'hr.leaves.create': { paramsTuple?: []; params?: {} }
    'hr.departments.index': { paramsTuple?: []; params?: {} }
    'project.settings': { paramsTuple?: []; params?: {} }
    'project.index': { paramsTuple?: []; params?: {} }
    'project.create': { paramsTuple?: []; params?: {} }
    'project.tasks': { paramsTuple?: []; params?: {} }
    'project.timesheets': { paramsTuple?: []; params?: {} }
    'project.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'helpdesk.sla': { paramsTuple?: []; params?: {} }
    'helpdesk.settings': { paramsTuple?: []; params?: {} }
    'helpdesk.index': { paramsTuple?: []; params?: {} }
    'helpdesk.create': { paramsTuple?: []; params?: {} }
    'helpdesk.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'contacts.statement': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.statement.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.index': { paramsTuple?: []; params?: {} }
    'product.categories.index': { paramsTuple?: []; params?: {} }
    'product.categories.create': { paramsTuple?: []; params?: {} }
    'product.categories.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.index': { paramsTuple?: []; params?: {} }
    'product.create': { paramsTuple?: []; params?: {} }
    'product.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.settings.index': { paramsTuple?: []; params?: {} }
    'sales.index': { paramsTuple?: []; params?: {} }
    'sales.create': { paramsTuple?: []; params?: {} }
    'sales.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.settings': { paramsTuple?: []; params?: {} }
    'crm.pipeline': { paramsTuple?: []; params?: {} }
    'crm.index': { paramsTuple?: []; params?: {} }
    'crm.create': { paramsTuple?: []; params?: {} }
    'crm.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.settings': { paramsTuple?: []; params?: {} }
    'purchase.index': { paramsTuple?: []; params?: {} }
    'purchase.create': { paramsTuple?: []; params?: {} }
    'purchase.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.settings.index': { paramsTuple?: []; params?: {} }
    'stock.index': { paramsTuple?: []; params?: {} }
    'stock.movements': { paramsTuple?: []; params?: {} }
    'stock.movements.create': { paramsTuple?: []; params?: {} }
    'stock.adjustments': { paramsTuple?: []; params?: {} }
    'stock.lots': { paramsTuple?: []; params?: {} }
    'stock.orderpoints': { paramsTuple?: []; params?: {} }
    'stock.locations.index': { paramsTuple?: []; params?: {} }
    'stock.locations.create': { paramsTuple?: []; params?: {} }
    'stock.locations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings': { paramsTuple?: []; params?: {} }
    'invoicing.overview': { paramsTuple?: []; params?: {} }
    'invoicing.invoices': { paramsTuple?: []; params?: {} }
    'invoicing.bills': { paramsTuple?: []; params?: {} }
    'invoicing.create': { paramsTuple?: []; params?: {} }
    'accounting.chart': { paramsTuple?: []; params?: {} }
    'accounting.journals.index': { paramsTuple?: []; params?: {} }
    'accounting.journals.create': { paramsTuple?: []; params?: {} }
    'accounting.journals.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'accounting.reports.trial_balance': { paramsTuple?: []; params?: {} }
    'accounting.reports.balance_sheet': { paramsTuple?: []; params?: {} }
    'accounting.reports.income_statement': { paramsTuple?: []; params?: {} }
    'invoicing.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.settings': { paramsTuple?: []; params?: {} }
    'mrp.overview': { paramsTuple?: []; params?: {} }
    'mrp.boms.index': { paramsTuple?: []; params?: {} }
    'mrp.boms.create': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.index': { paramsTuple?: []; params?: {} }
    'mrp.orders.index': { paramsTuple?: []; params?: {} }
    'mrp.orders.create': { paramsTuple?: []; params?: {} }
    'mrp.orders.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.settings': { paramsTuple?: []; params?: {} }
    'hr.overview': { paramsTuple?: []; params?: {} }
    'hr.employees.create': { paramsTuple?: []; params?: {} }
    'hr.employees.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.leaves.index': { paramsTuple?: []; params?: {} }
    'hr.leaves.create': { paramsTuple?: []; params?: {} }
    'hr.departments.index': { paramsTuple?: []; params?: {} }
    'project.settings': { paramsTuple?: []; params?: {} }
    'project.index': { paramsTuple?: []; params?: {} }
    'project.create': { paramsTuple?: []; params?: {} }
    'project.tasks': { paramsTuple?: []; params?: {} }
    'project.timesheets': { paramsTuple?: []; params?: {} }
    'project.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'helpdesk.sla': { paramsTuple?: []; params?: {} }
    'helpdesk.settings': { paramsTuple?: []; params?: {} }
    'helpdesk.index': { paramsTuple?: []; params?: {} }
    'helpdesk.create': { paramsTuple?: []; params?: {} }
    'helpdesk.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'product.settings.update': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.store': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.items.store': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.attributes.store': { paramsTuple?: []; params?: {} }
    'product.settings.attributes.values.store': { paramsTuple?: []; params?: {} }
    'product.settings.attributes.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'crm.settings.update': { paramsTuple?: []; params?: {} }
    'crm.store': { paramsTuple?: []; params?: {} }
    'crm.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.convert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.settings.update': { paramsTuple?: []; params?: {} }
    'purchase.store': { paramsTuple?: []; params?: {} }
    'purchase.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.settings.update': { paramsTuple?: []; params?: {} }
    'stock.movements.store': { paramsTuple?: []; params?: {} }
    'stock.adjustments.apply': { paramsTuple?: []; params?: {} }
    'stock.lots.store': { paramsTuple?: []; params?: {} }
    'stock.orderpoints.store': { paramsTuple?: []; params?: {} }
    'stock.orderpoints.run': { paramsTuple?: []; params?: {} }
    'stock.orderpoints.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.locations.store': { paramsTuple?: []; params?: {} }
    'stock.locations.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.locations.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings.update': { paramsTuple?: []; params?: {} }
    'invoicing.store': { paramsTuple?: []; params?: {} }
    'accounting.chart.store': { paramsTuple?: []; params?: {} }
    'accounting.journals.store': { paramsTuple?: []; params?: {} }
    'invoicing.from_sales': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.from_purchase': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.settings.update': { paramsTuple?: []; params?: {} }
    'mrp.boms.store': { paramsTuple?: []; params?: {} }
    'mrp.boms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.workcenters.store': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.store': { paramsTuple?: []; params?: {} }
    'mrp.orders.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.produce': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.orders.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.settings.update': { paramsTuple?: []; params?: {} }
    'hr.employees.store': { paramsTuple?: []; params?: {} }
    'hr.employees.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.employees.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.leaves.store': { paramsTuple?: []; params?: {} }
    'hr.leaves.approve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.leaves.reject': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.departments.store': { paramsTuple?: []; params?: {} }
    'hr.departments.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.settings.update': { paramsTuple?: []; params?: {} }
    'project.store': { paramsTuple?: []; params?: {} }
    'project.tasks.store': { paramsTuple?: []; params?: {} }
    'project.tasks.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.tasks.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.timesheets.store': { paramsTuple?: []; params?: {} }
    'project.timesheets.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'helpdesk.store': { paramsTuple?: []; params?: {} }
    'helpdesk.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}