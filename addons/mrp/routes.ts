import router from '@adonisjs/core/services/router'

const ManufacturingOrderController = () => import('./controllers/manufacturing_order_controller.ts')
const BomController = () => import('./controllers/bom_controller.ts')
const WorkcenterController = () => import('./controllers/workcenter_controller.ts')
const MrpSettingsController = () => import('./controllers/mrp_settings_controller.ts')

export default function mrpRoutes() {
  // ⚙️ MRP Ayarları
  router.get('/settings', [MrpSettingsController, 'index']).as('mrp.settings')
  router.post('/settings', [MrpSettingsController, 'update']).as('mrp.settings.update')

  // 📊 Üretim Gösterge Paneli
  router.get('/', [ManufacturingOrderController, 'overview']).as('mrp.overview')

  // 📜 Ürün Reçeteleri (BoM)
  router.get('/boms', [BomController, 'index']).as('mrp.boms.index')
  router.get('/boms/create', [BomController, 'create']).as('mrp.boms.create')
  router.post('/boms', [BomController, 'store']).as('mrp.boms.store')
  router.post('/boms/:id/delete', [BomController, 'destroy']).as('mrp.boms.destroy')

  // 🏭 İş Merkezleri & İstasyonlar (Workcenters)
  router.get('/workcenters', [WorkcenterController, 'index']).as('mrp.workcenters.index')
  router.post('/workcenters', [WorkcenterController, 'store']).as('mrp.workcenters.store')
  router.post('/workcenters/:id/delete', [WorkcenterController, 'destroy']).as('mrp.workcenters.destroy')

  // 🏭 Üretim Emirleri (MO)
  router.get('/orders', [ManufacturingOrderController, 'index']).as('mrp.orders.index')
  router.get('/orders/create', [ManufacturingOrderController, 'create']).as('mrp.orders.create')
  router.post('/orders', [ManufacturingOrderController, 'store']).as('mrp.orders.store')
  router.get('/orders/:id', [ManufacturingOrderController, 'show']).as('mrp.orders.show')
  router.get('/orders/:id/print', [ManufacturingOrderController, 'print']).as('mrp.orders.print')
  router.post('/orders/:id/confirm', [ManufacturingOrderController, 'confirm']).as('mrp.orders.confirm')
  router.post('/orders/:id/produce', [ManufacturingOrderController, 'produce']).as('mrp.orders.produce')
  router.post('/orders/:id/cancel', [ManufacturingOrderController, 'cancel']).as('mrp.orders.cancel')
}

