import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ManufacturingOrderController = () => import('./controllers/manufacturing_order_controller.ts')
const BomController = () => import('./controllers/bom_controller.ts')
const WorkcenterController = () => import('./controllers/workcenter_controller.ts')
const MaintenanceController = () => import('./controllers/maintenance_controller.ts')
const MrpSettingsController = () => import('./controllers/mrp_settings_controller.ts')
const MrpEnterpriseController = () => import('./controllers/mrp_enterprise_controller.ts')

export default function mrpRoutes() {
  // ⚙️ MRP Ayarları
  router
    .get('/settings', [MrpSettingsController, 'index'])
    .as('mrp.settings')
    .use(middleware.permission(['mrp.bom.manage', 'mrp.order.create']))
  router
    .post('/settings', [MrpSettingsController, 'update'])
    .as('mrp.settings.update')
    .use(middleware.permission('mrp.bom.manage'))

  // 📊 Üretim Gösterge Paneli
  router
    .get('/', [ManufacturingOrderController, 'overview'])
    .as('mrp.overview')
    .use(middleware.permission(['mrp.order.create', 'mrp.bom.manage', 'mrp.order.produce']))

  // 🎛️ Saha Kontrolü (MES Operatör Ekranı)
  router
    .get('/shop-floor', [MrpEnterpriseController, 'shopFloor'])
    .as('mrp.shop_floor')
    .use(middleware.permission(['mrp.order.produce', 'mrp.order.create']))
  router
    .post('/shop-floor/:id/:action', [MrpEnterpriseController, 'transitionOperation'])
    .as('mrp.shop_floor.transition')
    .where('id', router.matchers.number())
    .use(middleware.permission('mrp.order.produce'))

  // 📅 Malzeme İhtiyaç & Kapasite Planlama
  router
    .get('/planning', [MrpEnterpriseController, 'planning'])
    .as('mrp.planning')
    .use(middleware.permission(['mrp.bom.manage', 'mrp.order.create']))

  // 📈 OEE, Duruş & Maliyet Analitiği
  router
    .get('/analytics', [MrpEnterpriseController, 'analytics'])
    .as('mrp.analytics')
    .use(middleware.permission(['mrp.bom.manage', 'mrp.order.create', 'mrp.order.produce']))
  router
    .post('/analytics/downtime', [MrpEnterpriseController, 'storeDowntime'])
    .as('mrp.analytics.downtime')
    .use(middleware.permission('mrp.order.produce'))

  // 📜 Ürün Reçeteleri
  router
    .get('/boms', [BomController, 'index'])
    .as('mrp.boms.index')
    .use(middleware.permission(['mrp.bom.manage', 'mrp.order.create']))
  router
    .get('/boms/create', [BomController, 'create'])
    .as('mrp.boms.create')
    .use(middleware.permission('mrp.bom.manage'))
  router
    .post('/boms', [BomController, 'store'])
    .as('mrp.boms.store')
    .use(middleware.permission('mrp.bom.manage'))
  router
    .post('/boms/:id/delete', [BomController, 'destroy'])
    .as('mrp.boms.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('mrp.bom.manage'))

  // 🏭 İş Merkezleri & İstasyonlar
  router
    .get('/workcenters', [WorkcenterController, 'index'])
    .as('mrp.workcenters.index')
    .use(middleware.permission(['mrp.bom.manage', 'mrp.order.create']))
  router
    .post('/workcenters', [WorkcenterController, 'store'])
    .as('mrp.workcenters.store')
    .use(middleware.permission('mrp.bom.manage'))
  router
    .post('/workcenters/:id/delete', [WorkcenterController, 'destroy'])
    .as('mrp.workcenters.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('mrp.bom.manage'))

  // 🛠️ Makine & Ekipman Bakım Yönetimi
  router
    .get('/maintenance', [MaintenanceController, 'index'])
    .as('mrp.maintenance.index')
    .use(middleware.permission(['mrp.bom.manage', 'mrp.order.create']))
  router
    .post('/maintenance', [MaintenanceController, 'store'])
    .as('mrp.maintenance.store')
    .use(middleware.permission('mrp.order.create'))
  router
    .post('/maintenance/:id/stage', [MaintenanceController, 'updateStage'])
    .as('mrp.maintenance.stage')
    .where('id', router.matchers.number())
    .use(middleware.permission('mrp.order.produce'))
  router
    .post('/maintenance/:id/delete', [MaintenanceController, 'destroy'])
    .as('mrp.maintenance.destroy')
    .where('id', router.matchers.number())
    .use(middleware.permission('mrp.bom.manage'))

  // 🏭 Üretim Emirleri
  router
    .get('/orders', [ManufacturingOrderController, 'index'])
    .as('mrp.orders.index')
    .use(middleware.permission(['mrp.order.create', 'mrp.order.produce']))
  router
    .get('/orders/create', [ManufacturingOrderController, 'create'])
    .as('mrp.orders.create')
    .use(middleware.permission('mrp.order.create'))
  router
    .post('/orders', [ManufacturingOrderController, 'store'])
    .as('mrp.orders.store')
    .use(middleware.permission('mrp.order.create'))
  router
    .get('/orders/:id', [ManufacturingOrderController, 'show'])
    .as('mrp.orders.show')
    .where('id', router.matchers.number())
    .use(middleware.permission(['mrp.order.create', 'mrp.order.produce']))
  router
    .get('/orders/:id/print', [ManufacturingOrderController, 'print'])
    .as('mrp.orders.print')
    .where('id', router.matchers.number())
    .use(middleware.permission(['mrp.order.create', 'mrp.order.produce']))
  router
    .post('/orders/:id/confirm', [ManufacturingOrderController, 'confirm'])
    .as('mrp.orders.confirm')
    .where('id', router.matchers.number())
    .use(middleware.permission('mrp.order.create'))
  router
    .post('/orders/:id/produce', [ManufacturingOrderController, 'produce'])
    .as('mrp.orders.produce')
    .where('id', router.matchers.number())
    .use(middleware.permission('mrp.order.produce'))
  router
    .post('/orders/:id/cancel', [ManufacturingOrderController, 'cancel'])
    .as('mrp.orders.cancel')
    .where('id', router.matchers.number())
    .use(middleware.permission('mrp.order.create'))
}
