import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ContactController = () => import('./controllers/contact_controller.ts')
const ContactSubresourceController = () => import('./controllers/contact_subresource_controller.ts')
const ContactGovernanceController = () => import('./controllers/contact_governance_controller.ts')
const ContactConfigController = () => import('./controllers/contact_config_controller.ts')
const ContactSettingsController = () => import('./controllers/contact_settings_controller.ts')

export default function () {
  // ── 1. Named Hubs & Configuration (MUST be before /:id) ────────────────────
  router
    .get('/overview', [ContactController, 'overview'])
    .as('contacts.overview')
    .use(middleware.permission('contacts.view'))

  router
    .get('/risk', [ContactGovernanceController, 'riskHub'])
    .as('contacts.risk')
    .use(middleware.permission('contacts.view'))

  router
    .get('/duplicates', [ContactGovernanceController, 'duplicatesHub'])
    .as('contacts.duplicates')
    .use(middleware.permission('contacts.view'))
  router
    .post('/duplicates/merge', [ContactGovernanceController, 'merge'])
    .as('contacts.duplicates.merge')
    .use(middleware.permission('contacts.edit'))

  router
    .get('/documents', [ContactGovernanceController, 'documentsHub'])
    .as('contacts.documents')
    .use(middleware.permission('contacts.view'))

  router
    .get('/segments', [ContactConfigController, 'segments'])
    .as('contacts.segments.index')
    .use(middleware.permission('contacts.view'))
  router
    .post('/segments', [ContactConfigController, 'storeSegment'])
    .as('contacts.segments.store')
    .use(middleware.permission('contacts.edit'))
  router
    .post('/segments/:id/delete', [ContactConfigController, 'destroySegment'])
    .as('contacts.segments.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.delete'))

  router
    .get('/payment-terms', [ContactConfigController, 'paymentTerms'])
    .as('contacts.payment_terms.index')
    .use(middleware.permission('contacts.view'))
  router
    .post('/payment-terms', [ContactConfigController, 'storePaymentTerm'])
    .as('contacts.payment_terms.store')
    .use(middleware.permission('contacts.edit'))
  router
    .post('/payment-terms/:id/delete', [ContactConfigController, 'destroyPaymentTerm'])
    .as('contacts.payment_terms.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.delete'))

  router
    .get('/settings', [ContactSettingsController, 'index'])
    .as('contacts.settings.index')
    .use(middleware.permission('contacts.view'))
  router
    .post('/settings', [ContactSettingsController, 'update'])
    .as('contacts.settings.update')
    .use(middleware.permission('contacts.edit'))

  // ── 2. Core Business Partner CRUD ──────────────────────────────────────────
  router
    .get('/', [ContactController, 'index'])
    .as('contacts.index')
    .use(middleware.permission('contacts.view'))
  router
    .get('/create', [ContactController, 'create'])
    .as('contacts.create')
    .use(middleware.permission('contacts.create'))
  router
    .post('/', [ContactController, 'store'])
    .as('contacts.store')
    .use(middleware.permission('contacts.create'))
  router
    .get('/:id', [ContactController, 'show'])
    .as('contacts.show')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.view'))
  router
    .post('/:id', [ContactController, 'update'])
    .as('contacts.update')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
  router
    .post('/:id/delete', [ContactController, 'destroy'])
    .as('contacts.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.delete'))

  // ── 3. Lifecycle & Statements ──────────────────────────────────────────────
  router
    .post('/:id/lifecycle', [ContactGovernanceController, 'transitionLifecycle'])
    .as('contacts.lifecycle')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))

  router
    .get('/:id/statement', [ContactController, 'statement'])
    .as('contacts.statement')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.view'))
  router
    .get('/:id/statement/print', [ContactController, 'printStatement'])
    .as('contacts.statement.print')
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.view'))

  // ── 4. 360° Sub-Resources (Roles, Addresses, Bank, Relations, Company, KYC, Activities)
  router
    .post('/:id/roles', [ContactSubresourceController, 'storeRole'])
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
  router
    .post('/:id/roles/:roleId/delete', [ContactSubresourceController, 'destroyRole'])
    .where('id', router.matchers.number())
    .where('roleId', router.matchers.number())
    .use(middleware.permission('contacts.edit'))

  router
    .post('/:id/addresses', [ContactSubresourceController, 'storeAddress'])
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
  router
    .post('/:id/addresses/:addressId/delete', [ContactSubresourceController, 'destroyAddress'])
    .where('id', router.matchers.number())
    .where('addressId', router.matchers.number())
    .use(middleware.permission('contacts.edit'))

  router
    .post('/:id/bank-accounts', [ContactSubresourceController, 'storeBank'])
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
  router
    .post('/:id/bank-accounts/:bankId/delete', [ContactSubresourceController, 'destroyBank'])
    .where('id', router.matchers.number())
    .where('bankId', router.matchers.number())
    .use(middleware.permission('contacts.edit'))

  router
    .post('/:id/relationships', [ContactSubresourceController, 'storeRelationship'])
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
  router
    .post('/:id/relationships/:relId/delete', [ContactSubresourceController, 'destroyRelationship'])
    .where('id', router.matchers.number())
    .where('relId', router.matchers.number())
    .use(middleware.permission('contacts.edit'))

  router
    .post('/:id/company-views', [ContactSubresourceController, 'storeCompanyView'])
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
  router
    .post('/:id/company-views/:viewId/delete', [ContactSubresourceController, 'destroyCompanyView'])
    .where('id', router.matchers.number())
    .where('viewId', router.matchers.number())
    .use(middleware.permission('contacts.edit'))

  router
    .post('/:id/documents', [ContactSubresourceController, 'storeDocument'])
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
  router
    .post('/:id/documents/:docId/verify', [ContactSubresourceController, 'verifyDocument'])
    .where('id', router.matchers.number())
    .where('docId', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
  router
    .post('/:id/documents/:docId/delete', [ContactSubresourceController, 'destroyDocument'])
    .where('id', router.matchers.number())
    .where('docId', router.matchers.number())
    .use(middleware.permission('contacts.edit'))

  router
    .post('/:id/activities', [ContactSubresourceController, 'storeActivity'])
    .where('id', router.matchers.number())
    .use(middleware.permission('contacts.edit'))
}
