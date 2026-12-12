import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'new_account.create': { paramsTuple?: []; params?: {} }
    'new_account.store': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'session.store': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
    'system.health': { paramsTuple?: []; params?: {} }
    'api.v1.health': { paramsTuple?: []; params?: {} }
    'api.v1.me': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'apps.index': { paramsTuple?: []; params?: {} }
    'apps.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'apps.activate': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'apps.deactivate': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'settings.index': { paramsTuple?: []; params?: {} }
    'settings.general': { paramsTuple?: []; params?: {} }
    'settings.general.update': { paramsTuple?: []; params?: {} }
    'settings.permissions': { paramsTuple?: []; params?: {} }
    'settings.schedules': { paramsTuple?: []; params?: {} }
    'settings.schedules.run': { paramsTuple: [ParamValue]; params: {'key': ParamValue} }
    'settings.audit_logs': { paramsTuple?: []; params?: {} }
    'settings.mail': { paramsTuple?: []; params?: {} }
    'settings.mail.update': { paramsTuple?: []; params?: {} }
    'settings.mail.test': { paramsTuple?: []; params?: {} }
    'settings.currencies': { paramsTuple?: []; params?: {} }
    'settings.currencies.sync_tcmb': { paramsTuple?: []; params?: {} }
    'settings.currencies.store': { paramsTuple?: []; params?: {} }
    'settings.currencies.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.currencies.set_base': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.currencies.history': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.currencies.add_rate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.currencies.delete_rate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'api.currencies.convert': { paramsTuple?: []; params?: {} }
    'api.currencies.rates': { paramsTuple?: []; params?: {} }
    'api.currencies.rate_at_date': { paramsTuple?: []; params?: {} }
    'contacts.overview': { paramsTuple?: []; params?: {} }
    'contacts.risk': { paramsTuple?: []; params?: {} }
    'contacts.duplicates': { paramsTuple?: []; params?: {} }
    'contacts.duplicates.merge': { paramsTuple?: []; params?: {} }
    'contacts.documents': { paramsTuple?: []; params?: {} }
    'contacts.segments.index': { paramsTuple?: []; params?: {} }
    'contacts.segments.store': { paramsTuple?: []; params?: {} }
    'contacts.segments.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.payment_terms.index': { paramsTuple?: []; params?: {} }
    'contacts.payment_terms.store': { paramsTuple?: []; params?: {} }
    'contacts.payment_terms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.settings.index': { paramsTuple?: []; params?: {} }
    'contacts.settings.update': { paramsTuple?: []; params?: {} }
    'contacts.index': { paramsTuple?: []; params?: {} }
    'contacts.create': { paramsTuple?: []; params?: {} }
    'contacts.store': { paramsTuple?: []; params?: {} }
    'contacts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.lifecycle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.statement': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.statement.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.store_role': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_role': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'roleId': ParamValue} }
    'contact_subresource.store_address': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_address': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'addressId': ParamValue} }
    'contact_subresource.store_bank': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_bank': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'bankId': ParamValue} }
    'contact_subresource.store_relationship': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_relationship': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'relId': ParamValue} }
    'contact_subresource.store_company_view': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_company_view': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'viewId': ParamValue} }
    'contact_subresource.store_document': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.verify_document': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'docId': ParamValue} }
    'contact_subresource.destroy_document': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'docId': ParamValue} }
    'contact_subresource.store_activity': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.dashboard': { paramsTuple?: []; params?: {} }
    'product.revisions.hub': { paramsTuple?: []; params?: {} }
    'product.suppliers.catalog': { paramsTuple?: []; params?: {} }
    'product.api.search': { paramsTuple?: []; params?: {} }
    'product.api.quality': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.index': { paramsTuple?: []; params?: {} }
    'product.settings.update': { paramsTuple?: []; params?: {} }
    'product.templates.index': { paramsTuple?: []; params?: {} }
    'product.templates.store': { paramsTuple?: []; params?: {} }
    'product.templates.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.templates.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.index': { paramsTuple?: []; params?: {} }
    'product.categories.create': { paramsTuple?: []; params?: {} }
    'product.categories.store': { paramsTuple?: []; params?: {} }
    'product.categories.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.attributes.index': { paramsTuple?: []; params?: {} }
    'product.settings.attributes.store': { paramsTuple?: []; params?: {} }
    'product.settings.attributes.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.attributes.values.store': { paramsTuple?: []; params?: {} }
    'product.settings.attributes.values.update': { paramsTuple: [ParamValue]; params: {'valId': ParamValue} }
    'product.settings.attributes.values.delete': { paramsTuple: [ParamValue]; params: {'valId': ParamValue} }
    'product.settings.attributes.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.pricelists.index': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.store': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.pricelists.items.store': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.items.delete': { paramsTuple: [ParamValue]; params: {'itemId': ParamValue} }
    'product.settings.pricelists.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.uoms.index': { paramsTuple?: []; params?: {} }
    'product.uoms.store': { paramsTuple?: []; params?: {} }
    'product.uoms.categories.store': { paramsTuple?: []; params?: {} }
    'product.uoms.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.uoms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.variants.index': { paramsTuple?: []; params?: {} }
    'product.variants.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.variants.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.variants.generate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.variants.add': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.image.upload': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.image.remove': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.releases.upsert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.releases.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'releaseId': ParamValue} }
    'product.specs.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.specs.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'entryId': ParamValue} }
    'product.suppliers.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.suppliers.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'infoId': ParamValue} }
    'product.barcodes.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.barcodes.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'barcodeId': ParamValue} }
    'product.lifecycle.transition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.revisions.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.revisions.approve': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'revId': ParamValue} }
    'product.relations.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.relations.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'relId': ParamValue} }
    'product.channels.save': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.index': { paramsTuple?: []; params?: {} }
    'product.create': { paramsTuple?: []; params?: {} }
    'product.store': { paramsTuple?: []; params?: {} }
    'product.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.index': { paramsTuple?: []; params?: {} }
    'discuss.settings': { paramsTuple?: []; params?: {} }
    'discuss.api.bootstrap': { paramsTuple?: []; params?: {} }
    'discuss.api.messages': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.send': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.channels.create': { paramsTuple?: []; params?: {} }
    'discuss.api.direct': { paramsTuple?: []; params?: {} }
    'discuss.api.channels.archive': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.channels.pin': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.channels.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.messages.delete': { paramsTuple: [ParamValue]; params: {'msgId': ParamValue} }
    'discuss.api.messages.react': { paramsTuple: [ParamValue]; params: {'msgId': ParamValue} }
    'purchase.overview': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.index': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.create': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.store': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase_enterprise.approve_requisition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase_enterprise.convert_requisition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase_enterprise.destroy_requisition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.rfqs.index': { paramsTuple?: []; params?: {} }
    'purchase.rfqs.store': { paramsTuple?: []; params?: {} }
    'purchase_enterprise.store_rfq_bid': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase_enterprise.award_rfq_bid': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'bidId': ParamValue} }
    'purchase_enterprise.destroy_rfq': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.agreements.index': { paramsTuple?: []; params?: {} }
    'purchase.agreements.store': { paramsTuple?: []; params?: {} }
    'purchase_enterprise.destroy_agreement': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.matching': { paramsTuple?: []; params?: {} }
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
    'stock.quants': { paramsTuple?: []; params?: {} }
    'stock.scraps': { paramsTuple?: []; params?: {} }
    'stock.scraps.store': { paramsTuple?: []; params?: {} }
    'stock.scraps.validate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.valuation': { paramsTuple?: []; params?: {} }
    'stock.movements': { paramsTuple?: []; params?: {} }
    'stock.movements.create': { paramsTuple?: []; params?: {} }
    'stock.movements.store': { paramsTuple?: []; params?: {} }
    'stock.transfers': { paramsTuple?: []; params?: {} }
    'stock.transfers.store': { paramsTuple?: []; params?: {} }
    'stock.transfers.validate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.transfers.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.adjustments': { paramsTuple?: []; params?: {} }
    'stock.adjustments.apply': { paramsTuple?: []; params?: {} }
    'stock.lots': { paramsTuple?: []; params?: {} }
    'stock.lots.store': { paramsTuple?: []; params?: {} }
    'stock.lots.traceability': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'sales.overview': { paramsTuple?: []; params?: {} }
    'sales.quotations.index': { paramsTuple?: []; params?: {} }
    'sales.quotations.create': { paramsTuple?: []; params?: {} }
    'sales.quotations.store': { paramsTuple?: []; params?: {} }
    'sales.quotations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales_enterprise.send_quotation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales_enterprise.convert_quotation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales_enterprise.destroy_quotation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.subscriptions.index': { paramsTuple?: []; params?: {} }
    'sales.subscriptions.store': { paramsTuple?: []; params?: {} }
    'sales_enterprise.toggle_subscription': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales_enterprise.destroy_subscription': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.fulfillment': { paramsTuple?: []; params?: {} }
    'sales.settings.index': { paramsTuple?: []; params?: {} }
    'sales.settings.update': { paramsTuple?: []; params?: {} }
    'sales.index': { paramsTuple?: []; params?: {} }
    'sales.create': { paramsTuple?: []; params?: {} }
    'sales.store': { paramsTuple?: []; params?: {} }
    'sales.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.create_invoice': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.teams': { paramsTuple?: []; params?: {} }
    'crm.teams.store': { paramsTuple?: []; params?: {} }
    'crm.teams.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.settings': { paramsTuple?: []; params?: {} }
    'crm.settings.update': { paramsTuple?: []; params?: {} }
    'crm.settings.stages.store': { paramsTuple?: []; params?: {} }
    'crm.settings.stages.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.settings.lost_reasons.store': { paramsTuple?: []; params?: {} }
    'crm.settings.lost_reasons.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.leads': { paramsTuple?: []; params?: {} }
    'crm.leads.store': { paramsTuple?: []; params?: {} }
    'crm.leads.import': { paramsTuple?: []; params?: {} }
    'crm.web_lead': { paramsTuple?: []; params?: {} }
    'crm.leads.qualify': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.leads.discard': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.activities': { paramsTuple?: []; params?: {} }
    'crm.pipeline': { paramsTuple?: []; params?: {} }
    'crm.gantt': { paramsTuple?: []; params?: {} }
    'crm.index': { paramsTuple?: []; params?: {} }
    'crm.forecast': { paramsTuple?: []; params?: {} }
    'crm.create': { paramsTuple?: []; params?: {} }
    'crm.store': { paramsTuple?: []; params?: {} }
    'crm.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.schedule': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.lines.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.lines.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'lineId': ParamValue} }
    'crm.auto_assign': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.activities.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.activities.toggle': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'activityId': ParamValue} }
    'crm.activities.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'activityId': ParamValue} }
    'crm.stakeholders.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.stakeholders.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'stakeholderId': ParamValue} }
    'crm.convert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings': { paramsTuple?: []; params?: {} }
    'invoicing.settings.update': { paramsTuple?: []; params?: {} }
    'invoicing.dms.index': { paramsTuple?: []; params?: {} }
    'invoicing.dms.store': { paramsTuple?: []; params?: {} }
    'invoicing.dms.digitize': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.dms.convert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.dms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'accounting.reports.aging': { paramsTuple?: []; params?: {} }
    'accounting.reports.tax_return': { paramsTuple?: []; params?: {} }
    'accounting.fiscal_periods': { paramsTuple?: []; params?: {} }
    'accounting.fiscal_periods.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'accounting.bank_statements.index': { paramsTuple?: []; params?: {} }
    'accounting.bank_statements.store': { paramsTuple?: []; params?: {} }
    'accounting.bank_statements.reconcile': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'accounting.bank_statements.process_line': { paramsTuple: [ParamValue]; params: {'lineId': ParamValue} }
    'invoicing.from_sales': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.from_purchase': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.bills.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.bills.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.ubl': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.ubl': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.ubl_preview': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.ubl_preview': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.einvoice.send': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.einvoice.sync': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'accounting.store_account': { paramsTuple?: []; params?: {} }
    'accounting.store_journal_entry': { paramsTuple?: []; params?: {} }
    'bank_statement.store': { paramsTuple?: []; params?: {} }
    'bank_statement.process_reconcile': { paramsTuple: [ParamValue]; params: {'lineId': ParamValue} }
    'pos.terminal': { paramsTuple?: []; params?: {} }
    'pos.checkout': { paramsTuple?: []; params?: {} }
    'pos.sessions': { paramsTuple?: []; params?: {} }
    'pos.sessions.open': { paramsTuple?: []; params?: {} }
    'pos.sessions.close': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'helpdesk.sla': { paramsTuple?: []; params?: {} }
    'helpdesk.settings': { paramsTuple?: []; params?: {} }
    'helpdesk.index': { paramsTuple?: []; params?: {} }
    'helpdesk.create': { paramsTuple?: []; params?: {} }
    'helpdesk.store': { paramsTuple?: []; params?: {} }
    'helpdesk.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'helpdesk.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'portal.dashboard': { paramsTuple?: []; params?: {} }
    'portal.switchContact': { paramsTuple?: []; params?: {} }
    'portal.orders': { paramsTuple?: []; params?: {} }
    'portal.orderDetail': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'portal.signOrder': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'portal.invoices': { paramsTuple?: []; params?: {} }
    'portal.tickets': { paramsTuple?: []; params?: {} }
    'portal.createTicket': { paramsTuple?: []; params?: {} }
    'mrp.settings': { paramsTuple?: []; params?: {} }
    'mrp.settings.update': { paramsTuple?: []; params?: {} }
    'mrp.overview': { paramsTuple?: []; params?: {} }
    'mrp.shop_floor': { paramsTuple?: []; params?: {} }
    'mrp.shop_floor.transition': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'action': ParamValue} }
    'mrp.planning': { paramsTuple?: []; params?: {} }
    'mrp.analytics': { paramsTuple?: []; params?: {} }
    'mrp.analytics.downtime': { paramsTuple?: []; params?: {} }
    'mrp.boms.index': { paramsTuple?: []; params?: {} }
    'mrp.boms.create': { paramsTuple?: []; params?: {} }
    'mrp.boms.store': { paramsTuple?: []; params?: {} }
    'mrp.boms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.workcenters.index': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.store': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.maintenance.index': { paramsTuple?: []; params?: {} }
    'mrp.maintenance.store': { paramsTuple?: []; params?: {} }
    'mrp.maintenance.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.maintenance.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'hr.expenses.index': { paramsTuple?: []; params?: {} }
    'hr.expenses.store': { paramsTuple?: []; params?: {} }
    'hr.expenses.approve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.expenses.reject': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.expenses.reinvoice': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.expenses.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.expenses.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.payroll.index': { paramsTuple?: []; params?: {} }
    'hr.payroll.generate': { paramsTuple?: []; params?: {} }
    'hr.payroll.store': { paramsTuple?: []; params?: {} }
    'hr.payroll.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.payroll.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.payroll.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.payroll.post_accounting': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.recruitment.jobs': { paramsTuple?: []; params?: {} }
    'hr.recruitment.jobs.store': { paramsTuple?: []; params?: {} }
    'hr.recruitment.applicants': { paramsTuple?: []; params?: {} }
    'hr.recruitment.kanban': { paramsTuple?: []; params?: {} }
    'hr.recruitment.applicants.store': { paramsTuple?: []; params?: {} }
    'hr.recruitment.applicants.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.recruitment.applicants.hire': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.recruitment.applicants.convert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.departments.index': { paramsTuple?: []; params?: {} }
    'hr.departments.store': { paramsTuple?: []; params?: {} }
    'hr.departments.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.attendance.index': { paramsTuple?: []; params?: {} }
    'hr.attendance.store': { paramsTuple?: []; params?: {} }
    'hr.attendance.checkout': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.org_chart': { paramsTuple?: []; params?: {} }
    'hr.assets.index': { paramsTuple?: []; params?: {} }
    'hr.assets.store': { paramsTuple?: []; params?: {} }
    'hr.assets.return': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.appraisals.index': { paramsTuple?: []; params?: {} }
    'hr.appraisals.store': { paramsTuple?: []; params?: {} }
    'hr.appraisals.complete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.checklists.generate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.checklists.toggle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.employees.contracts.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.employees.documents.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.employees.documents.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'docId': ParamValue} }
    'hr.ess': { paramsTuple?: []; params?: {} }
    'hr.ess.link_self': { paramsTuple?: []; params?: {} }
    'hr.ess.checkin': { paramsTuple?: []; params?: {} }
    'hr.ess.checkout': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.shifts.index': { paramsTuple?: []; params?: {} }
    'hr.shifts.store': { paramsTuple?: []; params?: {} }
    'hr.shifts.assign': { paramsTuple?: []; params?: {} }
    'hr.holidays.index': { paramsTuple?: []; params?: {} }
    'hr.holidays.store': { paramsTuple?: []; params?: {} }
    'hr.holidays.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.advances.index': { paramsTuple?: []; params?: {} }
    'hr.advances.store': { paramsTuple?: []; params?: {} }
    'hr.advances.approve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.advances.reject': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.benefits.index': { paramsTuple?: []; params?: {} }
    'hr.benefits.store': { paramsTuple?: []; params?: {} }
    'hr.benefits.toggle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.payroll.bank_export': { paramsTuple?: []; params?: {} }
    'hr.payroll.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.trainings.index': { paramsTuple?: []; params?: {} }
    'hr.trainings.store': { paramsTuple?: []; params?: {} }
    'hr.trainings.enroll': { paramsTuple?: []; params?: {} }
    'hr.trainings.complete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.skills.index': { paramsTuple?: []; params?: {} }
    'hr.skills.store': { paramsTuple?: []; params?: {} }
    'hr.skills.assign': { paramsTuple?: []; params?: {} }
    'hr.goals.index': { paramsTuple?: []; params?: {} }
    'hr.goals.store': { paramsTuple?: []; params?: {} }
    'hr.goals.progress': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.communications.index': { paramsTuple?: []; params?: {} }
    'hr.announcements.store': { paramsTuple?: []; params?: {} }
    'hr.requests.store': { paramsTuple?: []; params?: {} }
    'hr.requests.resolve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.discipline.index': { paramsTuple?: []; params?: {} }
    'hr.discipline.store': { paramsTuple?: []; params?: {} }
    'hr.analytics': { paramsTuple?: []; params?: {} }
    'project.dashboard': { paramsTuple?: []; params?: {} }
    'project.time_entries': { paramsTuple?: []; params?: {} }
    'project.time_entries.store': { paramsTuple?: []; params?: {} }
    'project.time_entries.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.expenses': { paramsTuple?: []; params?: {} }
    'project.expenses.store': { paramsTuple?: []; params?: {} }
    'project.approvals': { paramsTuple?: []; params?: {} }
    'project.approvals.decide': { paramsTuple: [ParamValue,ParamValue]; params: {'kind': ParamValue,'id': ParamValue} }
    'project.materials': { paramsTuple?: []; params?: {} }
    'project.materials.store': { paramsTuple?: []; params?: {} }
    'project.materials.decide': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.subcontracts': { paramsTuple?: []; params?: {} }
    'project.subcontracts.store': { paramsTuple?: []; params?: {} }
    'project.subcontracts.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.resource_requests': { paramsTuple?: []; params?: {} }
    'project.resource_requests.store': { paramsTuple?: []; params?: {} }
    'project.resource_requests.fulfill': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.quotes': { paramsTuple?: []; params?: {} }
    'project.quotes.store': { paramsTuple?: []; params?: {} }
    'project.quotes.decide': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.billing_backlog': { paramsTuple?: []; params?: {} }
    'project.billing_backlog.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.invoices': { paramsTuple?: []; params?: {} }
    'project.invoices.generate': { paramsTuple?: []; params?: {} }
    'project.invoices.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.index': { paramsTuple?: []; params?: {} }
    'project.programs': { paramsTuple?: []; params?: {} }
    'project.programs.store': { paramsTuple?: []; params?: {} }
    'project.templates.store': { paramsTuple?: []; params?: {} }
    'project.templates.instantiate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.planning': { paramsTuple?: []; params?: {} }
    'project.planning.dependencies.store': { paramsTuple?: []; params?: {} }
    'project.planning.dependencies.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.planning.baselines.store': { paramsTuple?: []; params?: {} }
    'project.create': { paramsTuple?: []; params?: {} }
    'project.store': { paramsTuple?: []; params?: {} }
    'project.resources': { paramsTuple?: []; params?: {} }
    'project.resources.store': { paramsTuple?: []; params?: {} }
    'project.risks': { paramsTuple?: []; params?: {} }
    'project.risks.store': { paramsTuple?: []; params?: {} }
    'project.risks.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.contracts': { paramsTuple?: []; params?: {} }
    'project.contracts.store': { paramsTuple?: []; params?: {} }
    'project.milestones.store': { paramsTuple?: []; params?: {} }
    'project.milestones.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.actuals': { paramsTuple?: []; params?: {} }
    'project.actuals.proforma': { paramsTuple?: []; params?: {} }
    'project.analytics': { paramsTuple?: []; params?: {} }
    'project.api.wbs': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.api.analytics': { paramsTuple?: []; params?: {} }
    'project.tasks.store': { paramsTuple?: []; params?: {} }
    'project.tasks.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.tasks.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.lifecycle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.comments.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.comments.destroy': { paramsTuple: [ParamValue]; params: {'commentId': ParamValue} }
    'project.settings': { paramsTuple?: []; params?: {} }
    'project.settings.update': { paramsTuple?: []; params?: {} }
    'project.settings.price_roles.store': { paramsTuple?: []; params?: {} }
    'project.settings.price_roles.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.overview': { paramsTuple?: []; params?: {} }
    'quality.overview.index': { paramsTuple?: []; params?: {} }
    'quality.quarantine.index': { paramsTuple?: []; params?: {} }
    'quality.quarantine.store': { paramsTuple?: []; params?: {} }
    'quality.quarantine.decision': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.calibrations.index': { paramsTuple?: []; params?: {} }
    'quality.calibrations.store': { paramsTuple?: []; params?: {} }
    'quality.calibrations.renew': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.analytics': { paramsTuple?: []; params?: {} }
    'quality.settings': { paramsTuple?: []; params?: {} }
    'quality.settings.update': { paramsTuple?: []; params?: {} }
    'quality.points.index': { paramsTuple?: []; params?: {} }
    'quality.points.store': { paramsTuple?: []; params?: {} }
    'quality.points.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.checks.index': { paramsTuple?: []; params?: {} }
    'quality.checks.store': { paramsTuple?: []; params?: {} }
    'quality.checks.pass': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.checks.fail': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.alerts.index': { paramsTuple?: []; params?: {} }
    'quality.alerts.store': { paramsTuple?: []; params?: {} }
    'quality.alerts.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.teams.index': { paramsTuple?: []; params?: {} }
    'quality.teams.store': { paramsTuple?: []; params?: {} }
    'platform_admin.index': { paramsTuple?: []; params?: {} }
    'platform_admin.tenants.store': { paramsTuple?: []; params?: {} }
    'platform_admin.tenants.plan': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'platform_admin.tenants.suspend': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'platform_admin.tenants.activate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  GET: {
    'new_account.create': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'system.health': { paramsTuple?: []; params?: {} }
    'api.v1.health': { paramsTuple?: []; params?: {} }
    'api.v1.me': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'apps.index': { paramsTuple?: []; params?: {} }
    'apps.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'settings.index': { paramsTuple?: []; params?: {} }
    'settings.general': { paramsTuple?: []; params?: {} }
    'settings.permissions': { paramsTuple?: []; params?: {} }
    'settings.schedules': { paramsTuple?: []; params?: {} }
    'settings.audit_logs': { paramsTuple?: []; params?: {} }
    'settings.mail': { paramsTuple?: []; params?: {} }
    'settings.currencies': { paramsTuple?: []; params?: {} }
    'settings.currencies.history': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'api.currencies.convert': { paramsTuple?: []; params?: {} }
    'api.currencies.rates': { paramsTuple?: []; params?: {} }
    'api.currencies.rate_at_date': { paramsTuple?: []; params?: {} }
    'contacts.overview': { paramsTuple?: []; params?: {} }
    'contacts.risk': { paramsTuple?: []; params?: {} }
    'contacts.duplicates': { paramsTuple?: []; params?: {} }
    'contacts.documents': { paramsTuple?: []; params?: {} }
    'contacts.segments.index': { paramsTuple?: []; params?: {} }
    'contacts.payment_terms.index': { paramsTuple?: []; params?: {} }
    'contacts.settings.index': { paramsTuple?: []; params?: {} }
    'contacts.index': { paramsTuple?: []; params?: {} }
    'contacts.create': { paramsTuple?: []; params?: {} }
    'contacts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.statement': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.statement.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.dashboard': { paramsTuple?: []; params?: {} }
    'product.revisions.hub': { paramsTuple?: []; params?: {} }
    'product.suppliers.catalog': { paramsTuple?: []; params?: {} }
    'product.api.search': { paramsTuple?: []; params?: {} }
    'product.api.quality': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.index': { paramsTuple?: []; params?: {} }
    'product.templates.index': { paramsTuple?: []; params?: {} }
    'product.categories.index': { paramsTuple?: []; params?: {} }
    'product.categories.create': { paramsTuple?: []; params?: {} }
    'product.categories.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.attributes.index': { paramsTuple?: []; params?: {} }
    'product.pricelists.index': { paramsTuple?: []; params?: {} }
    'product.uoms.index': { paramsTuple?: []; params?: {} }
    'product.variants.index': { paramsTuple?: []; params?: {} }
    'product.index': { paramsTuple?: []; params?: {} }
    'product.create': { paramsTuple?: []; params?: {} }
    'product.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.index': { paramsTuple?: []; params?: {} }
    'discuss.settings': { paramsTuple?: []; params?: {} }
    'discuss.api.bootstrap': { paramsTuple?: []; params?: {} }
    'discuss.api.messages': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.overview': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.index': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.create': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.rfqs.index': { paramsTuple?: []; params?: {} }
    'purchase.agreements.index': { paramsTuple?: []; params?: {} }
    'purchase.matching': { paramsTuple?: []; params?: {} }
    'purchase.settings': { paramsTuple?: []; params?: {} }
    'purchase.index': { paramsTuple?: []; params?: {} }
    'purchase.create': { paramsTuple?: []; params?: {} }
    'purchase.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.settings.index': { paramsTuple?: []; params?: {} }
    'stock.index': { paramsTuple?: []; params?: {} }
    'stock.quants': { paramsTuple?: []; params?: {} }
    'stock.scraps': { paramsTuple?: []; params?: {} }
    'stock.valuation': { paramsTuple?: []; params?: {} }
    'stock.movements': { paramsTuple?: []; params?: {} }
    'stock.movements.create': { paramsTuple?: []; params?: {} }
    'stock.transfers': { paramsTuple?: []; params?: {} }
    'stock.adjustments': { paramsTuple?: []; params?: {} }
    'stock.lots': { paramsTuple?: []; params?: {} }
    'stock.lots.traceability': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.orderpoints': { paramsTuple?: []; params?: {} }
    'stock.locations.index': { paramsTuple?: []; params?: {} }
    'stock.locations.create': { paramsTuple?: []; params?: {} }
    'stock.locations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.overview': { paramsTuple?: []; params?: {} }
    'sales.quotations.index': { paramsTuple?: []; params?: {} }
    'sales.quotations.create': { paramsTuple?: []; params?: {} }
    'sales.quotations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.subscriptions.index': { paramsTuple?: []; params?: {} }
    'sales.fulfillment': { paramsTuple?: []; params?: {} }
    'sales.settings.index': { paramsTuple?: []; params?: {} }
    'sales.index': { paramsTuple?: []; params?: {} }
    'sales.create': { paramsTuple?: []; params?: {} }
    'sales.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.teams': { paramsTuple?: []; params?: {} }
    'crm.settings': { paramsTuple?: []; params?: {} }
    'crm.leads': { paramsTuple?: []; params?: {} }
    'crm.activities': { paramsTuple?: []; params?: {} }
    'crm.pipeline': { paramsTuple?: []; params?: {} }
    'crm.gantt': { paramsTuple?: []; params?: {} }
    'crm.index': { paramsTuple?: []; params?: {} }
    'crm.forecast': { paramsTuple?: []; params?: {} }
    'crm.create': { paramsTuple?: []; params?: {} }
    'crm.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings': { paramsTuple?: []; params?: {} }
    'invoicing.dms.index': { paramsTuple?: []; params?: {} }
    'invoicing.dms.digitize': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'accounting.reports.aging': { paramsTuple?: []; params?: {} }
    'accounting.reports.tax_return': { paramsTuple?: []; params?: {} }
    'accounting.fiscal_periods': { paramsTuple?: []; params?: {} }
    'accounting.bank_statements.index': { paramsTuple?: []; params?: {} }
    'accounting.bank_statements.reconcile': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.bills.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.bills.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.ubl': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.ubl': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.ubl_preview': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.ubl_preview': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'pos.terminal': { paramsTuple?: []; params?: {} }
    'pos.sessions': { paramsTuple?: []; params?: {} }
    'helpdesk.sla': { paramsTuple?: []; params?: {} }
    'helpdesk.settings': { paramsTuple?: []; params?: {} }
    'helpdesk.index': { paramsTuple?: []; params?: {} }
    'helpdesk.create': { paramsTuple?: []; params?: {} }
    'helpdesk.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'portal.dashboard': { paramsTuple?: []; params?: {} }
    'portal.orders': { paramsTuple?: []; params?: {} }
    'portal.orderDetail': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'portal.invoices': { paramsTuple?: []; params?: {} }
    'portal.tickets': { paramsTuple?: []; params?: {} }
    'mrp.settings': { paramsTuple?: []; params?: {} }
    'mrp.overview': { paramsTuple?: []; params?: {} }
    'mrp.shop_floor': { paramsTuple?: []; params?: {} }
    'mrp.planning': { paramsTuple?: []; params?: {} }
    'mrp.analytics': { paramsTuple?: []; params?: {} }
    'mrp.boms.index': { paramsTuple?: []; params?: {} }
    'mrp.boms.create': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.index': { paramsTuple?: []; params?: {} }
    'mrp.maintenance.index': { paramsTuple?: []; params?: {} }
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
    'hr.expenses.index': { paramsTuple?: []; params?: {} }
    'hr.payroll.index': { paramsTuple?: []; params?: {} }
    'hr.payroll.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.recruitment.jobs': { paramsTuple?: []; params?: {} }
    'hr.recruitment.applicants': { paramsTuple?: []; params?: {} }
    'hr.recruitment.kanban': { paramsTuple?: []; params?: {} }
    'hr.departments.index': { paramsTuple?: []; params?: {} }
    'hr.attendance.index': { paramsTuple?: []; params?: {} }
    'hr.org_chart': { paramsTuple?: []; params?: {} }
    'hr.assets.index': { paramsTuple?: []; params?: {} }
    'hr.appraisals.index': { paramsTuple?: []; params?: {} }
    'hr.ess': { paramsTuple?: []; params?: {} }
    'hr.shifts.index': { paramsTuple?: []; params?: {} }
    'hr.holidays.index': { paramsTuple?: []; params?: {} }
    'hr.advances.index': { paramsTuple?: []; params?: {} }
    'hr.benefits.index': { paramsTuple?: []; params?: {} }
    'hr.payroll.bank_export': { paramsTuple?: []; params?: {} }
    'hr.payroll.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.trainings.index': { paramsTuple?: []; params?: {} }
    'hr.skills.index': { paramsTuple?: []; params?: {} }
    'hr.goals.index': { paramsTuple?: []; params?: {} }
    'hr.communications.index': { paramsTuple?: []; params?: {} }
    'hr.discipline.index': { paramsTuple?: []; params?: {} }
    'hr.analytics': { paramsTuple?: []; params?: {} }
    'project.dashboard': { paramsTuple?: []; params?: {} }
    'project.time_entries': { paramsTuple?: []; params?: {} }
    'project.expenses': { paramsTuple?: []; params?: {} }
    'project.approvals': { paramsTuple?: []; params?: {} }
    'project.materials': { paramsTuple?: []; params?: {} }
    'project.subcontracts': { paramsTuple?: []; params?: {} }
    'project.resource_requests': { paramsTuple?: []; params?: {} }
    'project.quotes': { paramsTuple?: []; params?: {} }
    'project.billing_backlog': { paramsTuple?: []; params?: {} }
    'project.invoices': { paramsTuple?: []; params?: {} }
    'project.index': { paramsTuple?: []; params?: {} }
    'project.programs': { paramsTuple?: []; params?: {} }
    'project.planning': { paramsTuple?: []; params?: {} }
    'project.create': { paramsTuple?: []; params?: {} }
    'project.resources': { paramsTuple?: []; params?: {} }
    'project.risks': { paramsTuple?: []; params?: {} }
    'project.contracts': { paramsTuple?: []; params?: {} }
    'project.actuals': { paramsTuple?: []; params?: {} }
    'project.analytics': { paramsTuple?: []; params?: {} }
    'project.api.wbs': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.api.analytics': { paramsTuple?: []; params?: {} }
    'project.settings': { paramsTuple?: []; params?: {} }
    'project.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.overview': { paramsTuple?: []; params?: {} }
    'quality.overview.index': { paramsTuple?: []; params?: {} }
    'quality.quarantine.index': { paramsTuple?: []; params?: {} }
    'quality.calibrations.index': { paramsTuple?: []; params?: {} }
    'quality.analytics': { paramsTuple?: []; params?: {} }
    'quality.settings': { paramsTuple?: []; params?: {} }
    'quality.points.index': { paramsTuple?: []; params?: {} }
    'quality.checks.index': { paramsTuple?: []; params?: {} }
    'quality.alerts.index': { paramsTuple?: []; params?: {} }
    'quality.teams.index': { paramsTuple?: []; params?: {} }
    'platform_admin.index': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'new_account.create': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'system.health': { paramsTuple?: []; params?: {} }
    'api.v1.health': { paramsTuple?: []; params?: {} }
    'api.v1.me': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'apps.index': { paramsTuple?: []; params?: {} }
    'apps.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'settings.index': { paramsTuple?: []; params?: {} }
    'settings.general': { paramsTuple?: []; params?: {} }
    'settings.permissions': { paramsTuple?: []; params?: {} }
    'settings.schedules': { paramsTuple?: []; params?: {} }
    'settings.audit_logs': { paramsTuple?: []; params?: {} }
    'settings.mail': { paramsTuple?: []; params?: {} }
    'settings.currencies': { paramsTuple?: []; params?: {} }
    'settings.currencies.history': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'api.currencies.convert': { paramsTuple?: []; params?: {} }
    'api.currencies.rates': { paramsTuple?: []; params?: {} }
    'api.currencies.rate_at_date': { paramsTuple?: []; params?: {} }
    'contacts.overview': { paramsTuple?: []; params?: {} }
    'contacts.risk': { paramsTuple?: []; params?: {} }
    'contacts.duplicates': { paramsTuple?: []; params?: {} }
    'contacts.documents': { paramsTuple?: []; params?: {} }
    'contacts.segments.index': { paramsTuple?: []; params?: {} }
    'contacts.payment_terms.index': { paramsTuple?: []; params?: {} }
    'contacts.settings.index': { paramsTuple?: []; params?: {} }
    'contacts.index': { paramsTuple?: []; params?: {} }
    'contacts.create': { paramsTuple?: []; params?: {} }
    'contacts.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.statement': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.statement.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.dashboard': { paramsTuple?: []; params?: {} }
    'product.revisions.hub': { paramsTuple?: []; params?: {} }
    'product.suppliers.catalog': { paramsTuple?: []; params?: {} }
    'product.api.search': { paramsTuple?: []; params?: {} }
    'product.api.quality': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.index': { paramsTuple?: []; params?: {} }
    'product.templates.index': { paramsTuple?: []; params?: {} }
    'product.categories.index': { paramsTuple?: []; params?: {} }
    'product.categories.create': { paramsTuple?: []; params?: {} }
    'product.categories.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.attributes.index': { paramsTuple?: []; params?: {} }
    'product.pricelists.index': { paramsTuple?: []; params?: {} }
    'product.uoms.index': { paramsTuple?: []; params?: {} }
    'product.variants.index': { paramsTuple?: []; params?: {} }
    'product.index': { paramsTuple?: []; params?: {} }
    'product.create': { paramsTuple?: []; params?: {} }
    'product.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.index': { paramsTuple?: []; params?: {} }
    'discuss.settings': { paramsTuple?: []; params?: {} }
    'discuss.api.bootstrap': { paramsTuple?: []; params?: {} }
    'discuss.api.messages': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.overview': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.index': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.create': { paramsTuple?: []; params?: {} }
    'purchase.requisitions.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.rfqs.index': { paramsTuple?: []; params?: {} }
    'purchase.agreements.index': { paramsTuple?: []; params?: {} }
    'purchase.matching': { paramsTuple?: []; params?: {} }
    'purchase.settings': { paramsTuple?: []; params?: {} }
    'purchase.index': { paramsTuple?: []; params?: {} }
    'purchase.create': { paramsTuple?: []; params?: {} }
    'purchase.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.settings.index': { paramsTuple?: []; params?: {} }
    'stock.index': { paramsTuple?: []; params?: {} }
    'stock.quants': { paramsTuple?: []; params?: {} }
    'stock.scraps': { paramsTuple?: []; params?: {} }
    'stock.valuation': { paramsTuple?: []; params?: {} }
    'stock.movements': { paramsTuple?: []; params?: {} }
    'stock.movements.create': { paramsTuple?: []; params?: {} }
    'stock.transfers': { paramsTuple?: []; params?: {} }
    'stock.adjustments': { paramsTuple?: []; params?: {} }
    'stock.lots': { paramsTuple?: []; params?: {} }
    'stock.lots.traceability': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.orderpoints': { paramsTuple?: []; params?: {} }
    'stock.locations.index': { paramsTuple?: []; params?: {} }
    'stock.locations.create': { paramsTuple?: []; params?: {} }
    'stock.locations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.overview': { paramsTuple?: []; params?: {} }
    'sales.quotations.index': { paramsTuple?: []; params?: {} }
    'sales.quotations.create': { paramsTuple?: []; params?: {} }
    'sales.quotations.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.subscriptions.index': { paramsTuple?: []; params?: {} }
    'sales.fulfillment': { paramsTuple?: []; params?: {} }
    'sales.settings.index': { paramsTuple?: []; params?: {} }
    'sales.index': { paramsTuple?: []; params?: {} }
    'sales.create': { paramsTuple?: []; params?: {} }
    'sales.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.teams': { paramsTuple?: []; params?: {} }
    'crm.settings': { paramsTuple?: []; params?: {} }
    'crm.leads': { paramsTuple?: []; params?: {} }
    'crm.activities': { paramsTuple?: []; params?: {} }
    'crm.pipeline': { paramsTuple?: []; params?: {} }
    'crm.gantt': { paramsTuple?: []; params?: {} }
    'crm.index': { paramsTuple?: []; params?: {} }
    'crm.forecast': { paramsTuple?: []; params?: {} }
    'crm.create': { paramsTuple?: []; params?: {} }
    'crm.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings': { paramsTuple?: []; params?: {} }
    'invoicing.dms.index': { paramsTuple?: []; params?: {} }
    'invoicing.dms.digitize': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'accounting.reports.aging': { paramsTuple?: []; params?: {} }
    'accounting.reports.tax_return': { paramsTuple?: []; params?: {} }
    'accounting.fiscal_periods': { paramsTuple?: []; params?: {} }
    'accounting.bank_statements.index': { paramsTuple?: []; params?: {} }
    'accounting.bank_statements.reconcile': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.bills.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.bills.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.ubl': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.ubl': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.ubl_preview': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.invoices.ubl_preview': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'pos.terminal': { paramsTuple?: []; params?: {} }
    'pos.sessions': { paramsTuple?: []; params?: {} }
    'helpdesk.sla': { paramsTuple?: []; params?: {} }
    'helpdesk.settings': { paramsTuple?: []; params?: {} }
    'helpdesk.index': { paramsTuple?: []; params?: {} }
    'helpdesk.create': { paramsTuple?: []; params?: {} }
    'helpdesk.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'portal.dashboard': { paramsTuple?: []; params?: {} }
    'portal.orders': { paramsTuple?: []; params?: {} }
    'portal.orderDetail': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'portal.invoices': { paramsTuple?: []; params?: {} }
    'portal.tickets': { paramsTuple?: []; params?: {} }
    'mrp.settings': { paramsTuple?: []; params?: {} }
    'mrp.overview': { paramsTuple?: []; params?: {} }
    'mrp.shop_floor': { paramsTuple?: []; params?: {} }
    'mrp.planning': { paramsTuple?: []; params?: {} }
    'mrp.analytics': { paramsTuple?: []; params?: {} }
    'mrp.boms.index': { paramsTuple?: []; params?: {} }
    'mrp.boms.create': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.index': { paramsTuple?: []; params?: {} }
    'mrp.maintenance.index': { paramsTuple?: []; params?: {} }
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
    'hr.expenses.index': { paramsTuple?: []; params?: {} }
    'hr.payroll.index': { paramsTuple?: []; params?: {} }
    'hr.payroll.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.recruitment.jobs': { paramsTuple?: []; params?: {} }
    'hr.recruitment.applicants': { paramsTuple?: []; params?: {} }
    'hr.recruitment.kanban': { paramsTuple?: []; params?: {} }
    'hr.departments.index': { paramsTuple?: []; params?: {} }
    'hr.attendance.index': { paramsTuple?: []; params?: {} }
    'hr.org_chart': { paramsTuple?: []; params?: {} }
    'hr.assets.index': { paramsTuple?: []; params?: {} }
    'hr.appraisals.index': { paramsTuple?: []; params?: {} }
    'hr.ess': { paramsTuple?: []; params?: {} }
    'hr.shifts.index': { paramsTuple?: []; params?: {} }
    'hr.holidays.index': { paramsTuple?: []; params?: {} }
    'hr.advances.index': { paramsTuple?: []; params?: {} }
    'hr.benefits.index': { paramsTuple?: []; params?: {} }
    'hr.payroll.bank_export': { paramsTuple?: []; params?: {} }
    'hr.payroll.print': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.trainings.index': { paramsTuple?: []; params?: {} }
    'hr.skills.index': { paramsTuple?: []; params?: {} }
    'hr.goals.index': { paramsTuple?: []; params?: {} }
    'hr.communications.index': { paramsTuple?: []; params?: {} }
    'hr.discipline.index': { paramsTuple?: []; params?: {} }
    'hr.analytics': { paramsTuple?: []; params?: {} }
    'project.dashboard': { paramsTuple?: []; params?: {} }
    'project.time_entries': { paramsTuple?: []; params?: {} }
    'project.expenses': { paramsTuple?: []; params?: {} }
    'project.approvals': { paramsTuple?: []; params?: {} }
    'project.materials': { paramsTuple?: []; params?: {} }
    'project.subcontracts': { paramsTuple?: []; params?: {} }
    'project.resource_requests': { paramsTuple?: []; params?: {} }
    'project.quotes': { paramsTuple?: []; params?: {} }
    'project.billing_backlog': { paramsTuple?: []; params?: {} }
    'project.invoices': { paramsTuple?: []; params?: {} }
    'project.index': { paramsTuple?: []; params?: {} }
    'project.programs': { paramsTuple?: []; params?: {} }
    'project.planning': { paramsTuple?: []; params?: {} }
    'project.create': { paramsTuple?: []; params?: {} }
    'project.resources': { paramsTuple?: []; params?: {} }
    'project.risks': { paramsTuple?: []; params?: {} }
    'project.contracts': { paramsTuple?: []; params?: {} }
    'project.actuals': { paramsTuple?: []; params?: {} }
    'project.analytics': { paramsTuple?: []; params?: {} }
    'project.api.wbs': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.api.analytics': { paramsTuple?: []; params?: {} }
    'project.settings': { paramsTuple?: []; params?: {} }
    'project.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.overview': { paramsTuple?: []; params?: {} }
    'quality.overview.index': { paramsTuple?: []; params?: {} }
    'quality.quarantine.index': { paramsTuple?: []; params?: {} }
    'quality.calibrations.index': { paramsTuple?: []; params?: {} }
    'quality.analytics': { paramsTuple?: []; params?: {} }
    'quality.settings': { paramsTuple?: []; params?: {} }
    'quality.points.index': { paramsTuple?: []; params?: {} }
    'quality.checks.index': { paramsTuple?: []; params?: {} }
    'quality.alerts.index': { paramsTuple?: []; params?: {} }
    'quality.teams.index': { paramsTuple?: []; params?: {} }
    'platform_admin.index': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'new_account.store': { paramsTuple?: []; params?: {} }
    'session.store': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
    'apps.activate': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'apps.deactivate': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'settings.general.update': { paramsTuple?: []; params?: {} }
    'settings.schedules.run': { paramsTuple: [ParamValue]; params: {'key': ParamValue} }
    'settings.mail.update': { paramsTuple?: []; params?: {} }
    'settings.mail.test': { paramsTuple?: []; params?: {} }
    'settings.currencies.sync_tcmb': { paramsTuple?: []; params?: {} }
    'settings.currencies.store': { paramsTuple?: []; params?: {} }
    'settings.currencies.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.currencies.set_base': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.currencies.add_rate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'settings.currencies.delete_rate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.duplicates.merge': { paramsTuple?: []; params?: {} }
    'contacts.segments.store': { paramsTuple?: []; params?: {} }
    'contacts.segments.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.payment_terms.store': { paramsTuple?: []; params?: {} }
    'contacts.payment_terms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.settings.update': { paramsTuple?: []; params?: {} }
    'contacts.store': { paramsTuple?: []; params?: {} }
    'contacts.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contacts.lifecycle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.store_role': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_role': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'roleId': ParamValue} }
    'contact_subresource.store_address': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_address': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'addressId': ParamValue} }
    'contact_subresource.store_bank': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_bank': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'bankId': ParamValue} }
    'contact_subresource.store_relationship': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_relationship': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'relId': ParamValue} }
    'contact_subresource.store_company_view': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.destroy_company_view': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'viewId': ParamValue} }
    'contact_subresource.store_document': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'contact_subresource.verify_document': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'docId': ParamValue} }
    'contact_subresource.destroy_document': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'docId': ParamValue} }
    'contact_subresource.store_activity': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.update': { paramsTuple?: []; params?: {} }
    'product.templates.store': { paramsTuple?: []; params?: {} }
    'product.templates.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.templates.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.store': { paramsTuple?: []; params?: {} }
    'product.categories.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.categories.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.attributes.store': { paramsTuple?: []; params?: {} }
    'product.settings.attributes.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.attributes.values.store': { paramsTuple?: []; params?: {} }
    'product.settings.attributes.values.update': { paramsTuple: [ParamValue]; params: {'valId': ParamValue} }
    'product.settings.attributes.values.delete': { paramsTuple: [ParamValue]; params: {'valId': ParamValue} }
    'product.settings.attributes.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.pricelists.store': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.settings.pricelists.items.store': { paramsTuple?: []; params?: {} }
    'product.settings.pricelists.items.delete': { paramsTuple: [ParamValue]; params: {'itemId': ParamValue} }
    'product.settings.pricelists.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.uoms.store': { paramsTuple?: []; params?: {} }
    'product.uoms.categories.store': { paramsTuple?: []; params?: {} }
    'product.uoms.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.uoms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.variants.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.variants.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.variants.generate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.variants.add': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.image.upload': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.image.remove': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.releases.upsert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.releases.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'releaseId': ParamValue} }
    'product.specs.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.specs.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'entryId': ParamValue} }
    'product.suppliers.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.suppliers.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'infoId': ParamValue} }
    'product.barcodes.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.barcodes.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'barcodeId': ParamValue} }
    'product.lifecycle.transition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.revisions.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.revisions.approve': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'revId': ParamValue} }
    'product.relations.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.relations.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'relId': ParamValue} }
    'product.channels.save': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.store': { paramsTuple?: []; params?: {} }
    'product.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'product.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.send': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.channels.create': { paramsTuple?: []; params?: {} }
    'discuss.api.direct': { paramsTuple?: []; params?: {} }
    'discuss.api.channels.archive': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.channels.pin': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.channels.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'discuss.api.messages.delete': { paramsTuple: [ParamValue]; params: {'msgId': ParamValue} }
    'discuss.api.messages.react': { paramsTuple: [ParamValue]; params: {'msgId': ParamValue} }
    'purchase.requisitions.store': { paramsTuple?: []; params?: {} }
    'purchase_enterprise.approve_requisition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase_enterprise.convert_requisition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase_enterprise.destroy_requisition': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.rfqs.store': { paramsTuple?: []; params?: {} }
    'purchase_enterprise.store_rfq_bid': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase_enterprise.award_rfq_bid': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'bidId': ParamValue} }
    'purchase_enterprise.destroy_rfq': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.agreements.store': { paramsTuple?: []; params?: {} }
    'purchase_enterprise.destroy_agreement': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.settings.update': { paramsTuple?: []; params?: {} }
    'purchase.store': { paramsTuple?: []; params?: {} }
    'purchase.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'purchase.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.settings.update': { paramsTuple?: []; params?: {} }
    'stock.scraps.store': { paramsTuple?: []; params?: {} }
    'stock.scraps.validate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.movements.store': { paramsTuple?: []; params?: {} }
    'stock.transfers.store': { paramsTuple?: []; params?: {} }
    'stock.transfers.validate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.transfers.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.adjustments.apply': { paramsTuple?: []; params?: {} }
    'stock.lots.store': { paramsTuple?: []; params?: {} }
    'stock.orderpoints.store': { paramsTuple?: []; params?: {} }
    'stock.orderpoints.run': { paramsTuple?: []; params?: {} }
    'stock.orderpoints.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.locations.store': { paramsTuple?: []; params?: {} }
    'stock.locations.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'stock.locations.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.quotations.store': { paramsTuple?: []; params?: {} }
    'sales_enterprise.send_quotation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales_enterprise.convert_quotation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales_enterprise.destroy_quotation': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.subscriptions.store': { paramsTuple?: []; params?: {} }
    'sales_enterprise.toggle_subscription': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales_enterprise.destroy_subscription': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.settings.update': { paramsTuple?: []; params?: {} }
    'sales.store': { paramsTuple?: []; params?: {} }
    'sales.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.create_invoice': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'sales.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.teams.store': { paramsTuple?: []; params?: {} }
    'crm.teams.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.settings.update': { paramsTuple?: []; params?: {} }
    'crm.settings.stages.store': { paramsTuple?: []; params?: {} }
    'crm.settings.stages.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.settings.lost_reasons.store': { paramsTuple?: []; params?: {} }
    'crm.settings.lost_reasons.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.leads.store': { paramsTuple?: []; params?: {} }
    'crm.leads.import': { paramsTuple?: []; params?: {} }
    'crm.web_lead': { paramsTuple?: []; params?: {} }
    'crm.leads.qualify': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.leads.discard': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.store': { paramsTuple?: []; params?: {} }
    'crm.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.schedule': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.lines.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.lines.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'lineId': ParamValue} }
    'crm.auto_assign': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.activities.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.activities.toggle': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'activityId': ParamValue} }
    'crm.activities.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'activityId': ParamValue} }
    'crm.stakeholders.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.stakeholders.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'stakeholderId': ParamValue} }
    'crm.convert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'crm.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.settings.update': { paramsTuple?: []; params?: {} }
    'invoicing.dms.store': { paramsTuple?: []; params?: {} }
    'invoicing.dms.convert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.dms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.store': { paramsTuple?: []; params?: {} }
    'accounting.chart.store': { paramsTuple?: []; params?: {} }
    'accounting.journals.store': { paramsTuple?: []; params?: {} }
    'accounting.fiscal_periods.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'accounting.bank_statements.store': { paramsTuple?: []; params?: {} }
    'accounting.bank_statements.process_line': { paramsTuple: [ParamValue]; params: {'lineId': ParamValue} }
    'invoicing.from_sales': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.from_purchase': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.cancel': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.einvoice.send': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'invoicing.einvoice.sync': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'accounting.store_account': { paramsTuple?: []; params?: {} }
    'accounting.store_journal_entry': { paramsTuple?: []; params?: {} }
    'bank_statement.store': { paramsTuple?: []; params?: {} }
    'bank_statement.process_reconcile': { paramsTuple: [ParamValue]; params: {'lineId': ParamValue} }
    'pos.checkout': { paramsTuple?: []; params?: {} }
    'pos.sessions.open': { paramsTuple?: []; params?: {} }
    'pos.sessions.close': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'helpdesk.store': { paramsTuple?: []; params?: {} }
    'helpdesk.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'portal.switchContact': { paramsTuple?: []; params?: {} }
    'portal.signOrder': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'portal.createTicket': { paramsTuple?: []; params?: {} }
    'mrp.settings.update': { paramsTuple?: []; params?: {} }
    'mrp.shop_floor.transition': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'action': ParamValue} }
    'mrp.analytics.downtime': { paramsTuple?: []; params?: {} }
    'mrp.boms.store': { paramsTuple?: []; params?: {} }
    'mrp.boms.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.workcenters.store': { paramsTuple?: []; params?: {} }
    'mrp.workcenters.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.maintenance.store': { paramsTuple?: []; params?: {} }
    'mrp.maintenance.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'mrp.maintenance.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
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
    'hr.expenses.store': { paramsTuple?: []; params?: {} }
    'hr.expenses.approve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.expenses.reject': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.expenses.reinvoice': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.expenses.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.expenses.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.payroll.generate': { paramsTuple?: []; params?: {} }
    'hr.payroll.store': { paramsTuple?: []; params?: {} }
    'hr.payroll.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.payroll.pay': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.payroll.post_accounting': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.recruitment.jobs.store': { paramsTuple?: []; params?: {} }
    'hr.recruitment.applicants.store': { paramsTuple?: []; params?: {} }
    'hr.recruitment.applicants.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.recruitment.applicants.hire': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.recruitment.applicants.convert': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.departments.store': { paramsTuple?: []; params?: {} }
    'hr.departments.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.attendance.store': { paramsTuple?: []; params?: {} }
    'hr.attendance.checkout': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.assets.store': { paramsTuple?: []; params?: {} }
    'hr.assets.return': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.appraisals.store': { paramsTuple?: []; params?: {} }
    'hr.appraisals.complete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.checklists.generate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.checklists.toggle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.employees.contracts.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.employees.documents.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.employees.documents.destroy': { paramsTuple: [ParamValue,ParamValue]; params: {'id': ParamValue,'docId': ParamValue} }
    'hr.ess.link_self': { paramsTuple?: []; params?: {} }
    'hr.ess.checkin': { paramsTuple?: []; params?: {} }
    'hr.ess.checkout': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.shifts.store': { paramsTuple?: []; params?: {} }
    'hr.shifts.assign': { paramsTuple?: []; params?: {} }
    'hr.holidays.store': { paramsTuple?: []; params?: {} }
    'hr.holidays.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.advances.store': { paramsTuple?: []; params?: {} }
    'hr.advances.approve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.advances.reject': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.benefits.store': { paramsTuple?: []; params?: {} }
    'hr.benefits.toggle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.trainings.store': { paramsTuple?: []; params?: {} }
    'hr.trainings.enroll': { paramsTuple?: []; params?: {} }
    'hr.trainings.complete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.skills.store': { paramsTuple?: []; params?: {} }
    'hr.skills.assign': { paramsTuple?: []; params?: {} }
    'hr.goals.store': { paramsTuple?: []; params?: {} }
    'hr.goals.progress': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.announcements.store': { paramsTuple?: []; params?: {} }
    'hr.requests.store': { paramsTuple?: []; params?: {} }
    'hr.requests.resolve': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'hr.discipline.store': { paramsTuple?: []; params?: {} }
    'project.time_entries.store': { paramsTuple?: []; params?: {} }
    'project.time_entries.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.expenses.store': { paramsTuple?: []; params?: {} }
    'project.approvals.decide': { paramsTuple: [ParamValue,ParamValue]; params: {'kind': ParamValue,'id': ParamValue} }
    'project.materials.store': { paramsTuple?: []; params?: {} }
    'project.materials.decide': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.subcontracts.store': { paramsTuple?: []; params?: {} }
    'project.subcontracts.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.resource_requests.store': { paramsTuple?: []; params?: {} }
    'project.resource_requests.fulfill': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.quotes.store': { paramsTuple?: []; params?: {} }
    'project.quotes.decide': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.billing_backlog.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.invoices.generate': { paramsTuple?: []; params?: {} }
    'project.invoices.confirm': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.programs.store': { paramsTuple?: []; params?: {} }
    'project.templates.store': { paramsTuple?: []; params?: {} }
    'project.templates.instantiate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.planning.dependencies.store': { paramsTuple?: []; params?: {} }
    'project.planning.dependencies.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.planning.baselines.store': { paramsTuple?: []; params?: {} }
    'project.store': { paramsTuple?: []; params?: {} }
    'project.resources.store': { paramsTuple?: []; params?: {} }
    'project.risks.store': { paramsTuple?: []; params?: {} }
    'project.risks.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.contracts.store': { paramsTuple?: []; params?: {} }
    'project.milestones.store': { paramsTuple?: []; params?: {} }
    'project.milestones.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.actuals.proforma': { paramsTuple?: []; params?: {} }
    'project.tasks.store': { paramsTuple?: []; params?: {} }
    'project.tasks.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.tasks.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.lifecycle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.status': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.comments.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.comments.destroy': { paramsTuple: [ParamValue]; params: {'commentId': ParamValue} }
    'project.settings.update': { paramsTuple?: []; params?: {} }
    'project.settings.price_roles.store': { paramsTuple?: []; params?: {} }
    'project.settings.price_roles.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.update': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'project.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.quarantine.store': { paramsTuple?: []; params?: {} }
    'quality.quarantine.decision': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.calibrations.store': { paramsTuple?: []; params?: {} }
    'quality.calibrations.renew': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.settings.update': { paramsTuple?: []; params?: {} }
    'quality.points.store': { paramsTuple?: []; params?: {} }
    'quality.points.delete': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.checks.store': { paramsTuple?: []; params?: {} }
    'quality.checks.pass': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.checks.fail': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.alerts.store': { paramsTuple?: []; params?: {} }
    'quality.alerts.stage': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'quality.teams.store': { paramsTuple?: []; params?: {} }
    'platform_admin.tenants.store': { paramsTuple?: []; params?: {} }
    'platform_admin.tenants.plan': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'platform_admin.tenants.suspend': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'platform_admin.tenants.activate': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}