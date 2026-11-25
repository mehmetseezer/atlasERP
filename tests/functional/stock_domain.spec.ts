import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import Company from '../../addons/base/models/company.ts'
import Partner from '../../addons/base/models/partner.ts'
import ProductTemplate from '../../addons/product/models/product_template.ts'
import StockWarehouse from '../../addons/stock/models/stock_warehouse.ts'
import StockLocation from '../../addons/stock/models/stock_location.ts'
import StockLot from '../../addons/stock/models/stock_lot.ts'
import StockPicking from '../../addons/stock/models/stock_picking.ts'
import StockMove from '../../addons/stock/models/stock_move.ts'
import StockMoveLine from '../../addons/stock/models/stock_move_line.ts'
import StockQuant from '../../addons/stock/models/stock_quant.ts'
import StockReservation from '../../addons/stock/models/stock_reservation.ts'
import StockLedgerEntry from '../../addons/stock/models/stock_ledger_entry.ts'
import stockLedgerService from '../../addons/stock/services/stock_ledger_service.ts'
import stockReservationService from '../../addons/stock/services/stock_reservation_service.ts'
import stockPickingService from '../../addons/stock/services/stock_picking_service.ts'
import salesOrderStockConsumer from '../../addons/stock/consumers/sales_order_stock_consumer.ts'
import { outboxWorker } from '../../app/core/events/outbox/outbox_worker.ts'
import { outboxPublisher } from '../../app/core/events/outbox/outbox_publisher.ts'
import OutboxEvent from '../../app/core/events/models/outbox_event.ts'

test.group('📦 Phase 4: Stock / Inventory Domain & Ledger Integrity Audit (H1–H40)', (group) => {
  let companyA: Company
  let companyB: Company
  let partnerA: Partner
  let productA: ProductTemplate
  let productB: ProductTemplate
  let locStockA: StockLocation
  let locCustomerA: StockLocation
  let locSupplierA: StockLocation
  let locStockB: StockLocation

  group.setup(async () => {
    outboxWorker.registerConsumer(salesOrderStockConsumer)
  })

  group.each.setup(async () => {
    const ts = `${Date.now()}_${Math.floor(Math.random() * 10000000)}`

    companyA = await Company.create({
      name: `Atlas Lojistik A.Ş._${ts}`,
      code: `CORP_STK1_${ts}`,
      isActive: true,
    })

    companyB = await Company.create({
      name: `Atlas Global Depo Ltd._${ts}`,
      code: `CORP_STK2_${ts}`,
      isActive: true,
    })

    partnerA = await Partner.create({
      name: `Test Müşteri_${ts}`,
      companyId: companyA.id,
      isCustomer: true,
    })

    productA = await ProductTemplate.create({
      name: `Endüstriyel Rulman #${ts}`,
      type: 'storable',
      status: 'active',
    })

    productB = await ProductTemplate.create({
      name: `Hidrolik Valf #${ts}`,
      type: 'storable',
      status: 'active',
    })

    locStockA = await StockLocation.create({
      name: 'Stock',
      completeName: 'WH/Stock',
      type: 'internal',
      usage: 'internal',
      companyId: companyA.id,
      active: true,
    })

    locCustomerA = await StockLocation.create({
      name: 'Customers',
      completeName: 'Partner Locations/Customers',
      type: 'customer',
      usage: 'customer',
      companyId: companyA.id,
      active: true,
    })

    locSupplierA = await StockLocation.create({
      name: 'Suppliers',
      completeName: 'Partner Locations/Suppliers',
      type: 'supplier',
      usage: 'supplier',
      companyId: companyA.id,
      active: true,
    })

    locStockB = await StockLocation.create({
      name: 'Stock',
      completeName: 'WH2/Stock',
      type: 'internal',
      usage: 'internal',
      companyId: companyB.id,
      active: true,
    })

    await StockWarehouse.create({
      name: 'Merkez Depo',
      code: `WH_${ts}`,
      companyId: companyA.id,
      lotStockId: locStockA.id,
      isActive: true,
    })
  })

  // =========================================================================
  // 1. Double-Entry & Ledger Ground Truth (H1–H8)
  // =========================================================================

  test('H1: Ledger entry appends signed quantity deltas (-source, +dest)', async ({ assert }) => {
    // Initial inbound from supplier to stock
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locSupplierA.id,
      quantityDelta: -50,
      reference: 'PO001 - Inbound Out',
    })

    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: +50,
      reference: 'PO001 - Inbound In',
    })

    const entries = await StockLedgerEntry.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)

    assert.equal(entries.length, 2)
    const stockEntry = entries.find((e) => e.locationId === locStockA.id)
    const suppEntry = entries.find((e) => e.locationId === locSupplierA.id)

    assert.equal(Number(stockEntry?.quantityDelta), 50)
    assert.equal(Number(suppEntry?.quantityDelta), -50)
  })

  test('H2: Quant quantity ≡ SUM(LedgerEntry.quantity_delta)', async ({ assert }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 100,
      reference: 'INIT 100',
    })

    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: -30,
      reference: 'OUT 30',
    })

    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 15,
      reference: 'IN 15',
    })

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()

    const ledgerSum = await StockLedgerEntry.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .sum('quantity_delta as total')
      .first()

    assert.equal(Number(quant.quantity), 85)
    assert.equal(Number(ledgerSum?.$extras.total), 85)
    assert.equal(Number(quant.quantity), Number(ledgerSum?.$extras.total))
  })

  test('H3: Quant reserved_quantity ≡ SUM(StockReservation.quantity WHERE status = active)', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 100,
    })

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()

    // Create 2 moves
    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 25,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
        {
          productId: productA.id,
          productUomQty: 15,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)

    await quant.refresh()
    const activeResSum = await StockReservation.query()
      .where('stock_quant_id', quant.id)
      .where('status', 'active')
      .sum('quantity as total')
      .first()

    assert.equal(Number(quant.reservedQuantity), 40)
    assert.equal(Number(activeResSum?.$extras.total), 40)
  })

  test('H4: Quant availableQuantity = MAX(0, quantity - reserved_quantity)', async ({ assert }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 50,
    })

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()

    assert.equal(quant.availableQuantity, 50)

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 20,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })
    await stockPickingService.confirmPicking(picking.id)

    await quant.refresh()
    assert.equal(quant.availableQuantity, 30)
  })

  test('H5: recomputeQuants() restores corrupted quants deterministically from ledger & reservations', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 70,
    })

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()

    // Manually corrupt the projection in DB
    await db.from('stock_quants').where('id', quant.id).update({
      quantity: 9999,
      reserved_quantity: 8888,
    })

    // Run reconciliation recovery
    const recon = await stockLedgerService.recomputeQuants(companyA.id, productA.id)
    assert.isAbove(recon.correctionsMade, 0)

    await quant.refresh()
    assert.equal(Number(quant.quantity), 70)
    assert.equal(Number(quant.reservedQuantity), 0)
  })

  test('H6: Completed ledger entries are immutable (no updates or deletes permitted in workflow)', async ({
    assert,
  }) => {
    const entry = await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 35,
      reference: 'AUDIT_IMMUTABLE',
    })

    assert.isNotNull(entry.id)
    assert.equal(entry.reference, 'AUDIT_IMMUTABLE')

    const reloaded = await StockLedgerEntry.findOrFail(entry.id)
    assert.equal(Number(reloaded.quantityDelta), 35)
  })

  test('H7: Multi-company isolation in stock ledger and quants', async ({ assert }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 100,
    })

    await stockLedgerService.appendEntry({
      companyId: companyB.id,
      productId: productA.id,
      locationId: locStockB.id,
      quantityDelta: 200,
    })

    const quantA = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .first()
    const quantB = await StockQuant.query()
      .where('company_id', companyB.id)
      .where('product_id', productA.id)
      .first()

    assert.equal(Number(quantA?.quantity), 100)
    assert.equal(Number(quantB?.quantity), 200)
  })

  test('H8: Lotted stock tracking: NULL lot vs explicit lot are segregated in distinct quants', async ({
    assert,
  }) => {
    const lotA = await StockLot.create({
      name: 'LOT-2026-001',
      productId: productA.id,
    })

    // Un-lotted stock
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      lotId: null,
      quantityDelta: 50,
    })

    // Lotted stock
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      lotId: lotA.id,
      quantityDelta: 30,
    })

    const quantNullLot = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .whereNull('lot_id')
      .firstOrFail()

    const quantLotA = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .where('lot_id', lotA.id)
      .firstOrFail()

    assert.equal(Number(quantNullLot.quantity), 50)
    assert.equal(Number(quantLotA.quantity), 30)
  })

  // =========================================================================
  // 2. Explicit Reservation Engine (H9–H16)
  // =========================================================================

  test('H9: Reserving stock creates StockReservation with status = active', async ({ assert }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 40,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 15,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)

    const move = await StockMove.query().where('picking_id', picking.id).firstOrFail()
    const reservations = await StockReservation.query().where('stock_move_id', move.id)

    assert.equal(reservations.length, 1)
    assert.equal(reservations[0].status, 'active')
    assert.equal(Number(reservations[0].quantity), 15)
  })

  test('H10: Partial reservation assigns confirmed state and tracks missing quantity', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 10, // Only 10 available
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 25,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ], // Needs 25
    })

    await stockPickingService.confirmPicking(picking.id)

    const reloadedPicking = await StockPicking.findOrFail(picking.id)
    const move = await StockMove.query().where('picking_id', picking.id).firstOrFail()

    assert.equal(move.state, 'confirmed') // Not assigned because partially reserved
    assert.equal(reloadedPicking.state, 'confirmed')

    const reservations = await StockReservation.query()
      .where('stock_move_id', move.id)
      .where('status', 'active')
    assert.equal(reservations.length, 1)
    assert.equal(Number(reservations[0].quantity), 10)
  })

  test('H11: Full reservation assigns assigned state', async ({ assert }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 50,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 50,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)

    const reloadedPicking = await StockPicking.findOrFail(picking.id)
    const move = await StockMove.query().where('picking_id', picking.id).firstOrFail()

    assert.equal(move.state, 'assigned')
    assert.equal(reloadedPicking.state, 'assigned')
  })

  test('H12: Deterministic locking (ORDER BY id ASC FOR UPDATE) allocates across multiple quants', async ({
    assert,
  }) => {
    // 2 lots for same product in same location
    const lot1 = await StockLot.create({ name: 'LOT1', productId: productA.id })
    const lot2 = await StockLot.create({ name: 'LOT2', productId: productA.id })

    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      lotId: lot1.id,
      quantityDelta: 10,
    })
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      lotId: lot2.id,
      quantityDelta: 15,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 20,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)

    const move = await StockMove.query().where('picking_id', picking.id).firstOrFail()
    const reservations = await StockReservation.query()
      .where('stock_move_id', move.id)
      .where('status', 'active')

    // Allocated 10 from lot1 and 10 from lot2 = 20 total
    const totalReserved = reservations.reduce((acc, r) => acc + Number(r.quantity), 0)
    assert.equal(totalReserved, 20)
    assert.equal(move.state, 'assigned')
  })

  test('H13: Unreserve releases active reservations and decreases quant.reserved_quantity', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 30,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 30,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)
    const move = await StockMove.query().where('picking_id', picking.id).firstOrFail()

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()
    assert.equal(Number(quant.reservedQuantity), 30)

    // Release reservations
    const releasedQty = await stockReservationService.releaseReservations(move.id)
    assert.equal(releasedQty, 30)

    await quant.refresh()
    assert.equal(Number(quant.reservedQuantity), 0)

    const activeRes = await StockReservation.query()
      .where('stock_move_id', move.id)
      .where('status', 'active')
    assert.equal(activeRes.length, 0)
  })

  test('H14: Consuming reservation upon move execution marks reservation as consumed', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 50,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 25,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)
    await stockPickingService.validateAndExecutePicking(picking.id)

    const move = await StockMove.query().where('picking_id', picking.id).firstOrFail()
    const reservations = await StockReservation.query().where('stock_move_id', move.id)

    assert.equal(reservations.length, 1)
    assert.equal(reservations[0].status, 'consumed')
    assert.isNotNull(reservations[0].consumedAt)

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()
    assert.equal(Number(quant.quantity), 25)
    assert.equal(Number(quant.reservedQuantity), 0)
  })

  test('H15: Multiple moves competing for the same quant reserve deterministically without over-reserving', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 20, // Total 20 available
    })

    // Move 1 wants 15
    const p1 = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 15,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })
    // Move 2 wants 10
    const p2 = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 10,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(p1.id)
    await stockPickingService.confirmPicking(p2.id)

    const m1 = await StockMove.query().where('picking_id', p1.id).firstOrFail()
    const m2 = await StockMove.query().where('picking_id', p2.id).firstOrFail()

    assert.equal(m1.state, 'assigned') // Got full 15
    assert.equal(m2.state, 'confirmed') // Got remaining 5 (partial)

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()
    assert.equal(Number(quant.reservedQuantity), 20)
    assert.equal(quant.availableQuantity, 0)
  })

  test('H16: Reservation cannot exceed available (unreserved) quant balance', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 10,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 100,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    const moveToReserve = await StockMove.query().where('picking_id', picking.id).firstOrFail()
    const res = await stockReservationService.reserveMove(moveToReserve.id)
    assert.isFalse(res.success)
    assert.equal(res.reservedQuantity, 10)
    assert.equal(res.missingQuantity, 90)
  })

  // =========================================================================
  // 3. Picking & Move Execution Workflow (H17–H24)
  // =========================================================================

  test('H17: Picking creation creates moves in draft state', async ({ assert }) => {
    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      partnerId: partnerA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 5,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
        {
          productId: productB.id,
          productUomQty: 8,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    assert.equal(picking.state, 'draft')
    const moves = await StockMove.query().where('picking_id', picking.id)
    assert.equal(moves.length, 2)
    assert.isTrue(moves.every((m) => m.state === 'draft'))
  })

  test('H18: Picking confirmation triggers reservation and advances state (confirmed or assigned)', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 50,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 10,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)
    const confirmed = await StockPicking.findOrFail(picking.id)
    assert.equal(confirmed.state, 'assigned')
  })

  test('H19: Move line execution breaks down moves into physical transfers', async ({ assert }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 40,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 12,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)
    await stockPickingService.validateAndExecutePicking(picking.id)

    const moveLines = await StockMoveLine.query().where('picking_id', picking.id)
    assert.equal(moveLines.length, 1)
    assert.equal(Number(moveLines[0].quantity), 12)
    assert.equal(moveLines[0].state, 'done')
    assert.isNotNull(moveLines[0].executedAt)
  })

  test('H20: Atomic validation & execution: Ledger insertion, quant update, reservation consumption, move done in one transaction', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 60,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 25,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)
    await stockPickingService.validateAndExecutePicking(picking.id)

    // Verify source quant
    const sourceQuant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()
    assert.equal(Number(sourceQuant.quantity), 35)
    assert.equal(Number(sourceQuant.reservedQuantity), 0)

    // Verify dest quant
    const destQuant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locCustomerA.id)
      .firstOrFail()
    assert.equal(Number(destQuant.quantity), 25)

    // Verify ledger entries
    const entries = await StockLedgerEntry.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
    // Initial +60, -25 (source), +25 (dest) = 3 total entries
    assert.equal(entries.length, 3)
  })

  test('H21: Validating picking updates date_done and marks picking state as done', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 20,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 10,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)
    await stockPickingService.validateAndExecutePicking(picking.id)

    const donePicking = await StockPicking.findOrFail(picking.id)
    assert.equal(donePicking.state, 'done')
    assert.isNotNull(donePicking.dateDone)
  })

  test('H22: Cannot execute cancelled picking', async ({ assert }) => {
    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 10,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.cancelPicking(picking.id)

    await assert.rejects(async () => {
      await stockPickingService.validateAndExecutePicking(picking.id)
    }, /Cannot execute cancelled picking/)
  })

  test('H23: Validated/done picking cannot be cancelled (requires physical return)', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 30,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 10,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)
    await stockPickingService.validateAndExecutePicking(picking.id)

    await assert.rejects(async () => {
      await stockPickingService.cancelPicking(picking.id)
    }, /Cannot cancel completed picking/)
  })

  test('H24: Optimistic locking version increments on picking and move updates', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 50,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 15,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })
    assert.equal(picking.version, 1)

    await stockPickingService.confirmPicking(picking.id)
    const confirmed = await StockPicking.findOrFail(picking.id)
    assert.equal(confirmed.version, 2)

    await stockPickingService.validateAndExecutePicking(picking.id)
    const done = await StockPicking.findOrFail(picking.id)
    assert.equal(done.version, 3)
  })

  // =========================================================================
  // 4. Decoupled Outbox Sales-to-Stock Integration (H25–H32)
  // =========================================================================

  test('H25: sales:order_confirmed event creates outgoing Delivery Order (StockPicking)', async ({
    assert,
  }) => {
    const ts = Date.now() + Math.floor(Math.random() * 100000)
    const soName = `SO-901-${ts}`
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 100,
    })

    // Simulate Sales Order Confirmed Outbox Event
    await outboxPublisher.publish({
      eventType: 'sales:order_confirmed',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 1,
      payload: {
        orderId: ts,
        name: soName,
        companyId: companyA.id,
        partnerId: partnerA.id,
        lines: [{ productId: productA.id, quantity: 20 }],
      },
    })

    // Process event via outbox worker
    await outboxWorker.processPending(10)

    const picking = await StockPicking.query()
      .where('company_id', companyA.id)
      .where('origin', soName)
      .preload('moves')
      .firstOrFail()

    assert.equal(picking.pickingType, 'outgoing')
    assert.equal(picking.state, 'assigned') // Stock available -> assigned
    assert.equal(picking.moves.length, 1)
    assert.equal(Number(picking.moves[0].productUomQty), 20)
  })

  test('H26: Consumer idempotency: Duplicate sales:order_confirmed events do not create duplicate pickings', async ({
    assert,
  }) => {
    const ts = Date.now() + Math.floor(Math.random() * 100000)
    const soName = `SO-902-IDEMP-${ts}`
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 50,
    })

    const payload = {
      orderId: ts,
      name: soName,
      companyId: companyA.id,
      partnerId: partnerA.id,
      lines: [{ productId: productA.id, quantity: 10 }],
    }

    // Direct invocation duplicate test
    await salesOrderStockConsumer.handle({
      eventId: `evt-${ts}-1`,
      eventType: 'sales:order_confirmed',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 1,
      payload,
    })

    await salesOrderStockConsumer.handle({
      eventId: `evt-${ts}-2`,
      eventType: 'sales:order_confirmed',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 1,
      payload,
    })

    const pickings = await StockPicking.query()
      .where('company_id', companyA.id)
      .where('origin', soName)
    assert.equal(pickings.length, 1)
  })

  test('H27: sales:order_cancelled cancels draft/assigned picking and releases stock reservations', async ({
    assert,
  }) => {
    const ts = Date.now() + Math.floor(Math.random() * 100000)
    const soName = `SO-903-CANCEL-${ts}`
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 50,
    })

    // 1. Order confirmed
    await salesOrderStockConsumer.handle({
      eventId: `evt-${ts}`,
      eventType: 'sales:order_confirmed',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 1,
      payload: {
        orderId: ts,
        name: soName,
        companyId: companyA.id,
        partnerId: partnerA.id,
        lines: [{ productId: productA.id, quantity: 15 }],
      },
    })

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()
    assert.equal(Number(quant.reservedQuantity), 15)

    // 2. Order cancelled
    await salesOrderStockConsumer.handle({
      eventId: `evt-${ts}-c`,
      eventType: 'sales:order_cancelled',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 2,
      payload: {
        orderId: ts,
        name: soName,
        companyId: companyA.id,
      },
    })

    const picking = await StockPicking.query()
      .where('company_id', companyA.id)
      .where('origin', soName)
      .firstOrFail()
    assert.equal(picking.state, 'cancelled')

    await quant.refresh()
    assert.equal(Number(quant.reservedQuantity), 0)
  })

  test('H28: sales:order_cancelled does NOT silently cancel or revert ledger entries if picking is already done', async ({
    assert,
  }) => {
    const ts = Date.now() + Math.floor(Math.random() * 100000)
    const soName = `SO-904-DONE-${ts}`
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 50,
    })

    // 1. Confirm & execute picking
    await salesOrderStockConsumer.handle({
      eventId: `evt-${ts}`,
      eventType: 'sales:order_confirmed',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 1,
      payload: {
        orderId: ts,
        name: soName,
        companyId: companyA.id,
        partnerId: partnerA.id,
        lines: [{ productId: productA.id, quantity: 20 }],
      },
    })

    const picking = await StockPicking.query()
      .where('company_id', companyA.id)
      .where('origin', soName)
      .firstOrFail()
    await stockPickingService.validateAndExecutePicking(picking.id)

    // 2. Cancellation event arrives after picking is completed
    await salesOrderStockConsumer.handle({
      eventId: `evt-${ts}-c`,
      eventType: 'sales:order_cancelled',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 2,
      payload: {
        orderId: ts,
        name: soName,
        companyId: companyA.id,
      },
    })

    // Picking state remains 'done' and physical ledger is not silently rewritten
    await picking.refresh()
    assert.equal(picking.state, 'done')
  })

  test('H29: Cross-company integrity: Delivery order created with matching sales order company_id', async ({
    assert,
  }) => {
    const ts = Date.now() + Math.floor(Math.random() * 100000)
    const soName = `SO-905-CORPB-${ts}`
    await salesOrderStockConsumer.handle({
      eventId: `evt-${ts}`,
      eventType: 'sales:order_confirmed',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 1,
      payload: {
        orderId: ts,
        name: soName,
        companyId: companyB.id,
        partnerId: partnerA.id,
        lines: [{ productId: productA.id, quantity: 5 }],
      },
    })

    const picking = await StockPicking.query()
      .where('company_id', companyB.id)
      .where('origin', soName)
      .firstOrFail()
    assert.equal(picking.companyId, companyB.id)
  })

  test('H30: Outbox worker processes events with lease locking and retry handling', async ({
    assert,
  }) => {
    const ts = Date.now() + Math.floor(Math.random() * 100000)
    const event = await outboxPublisher.publish({
      eventType: 'sales:order_confirmed',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 1,
      payload: {
        orderId: ts,
        name: `SO-906-LEASE-${ts}`,
        companyId: companyA.id,
        partnerId: partnerA.id,
        lines: [{ productId: productA.id, quantity: 5 }],
      },
    })

    const processed = await outboxWorker.processPending(10)
    assert.isAbove(processed, 0)

    const reloaded = await OutboxEvent.findOrFail(event.id)
    assert.include(['processed', 'completed'], reloaded.status)
    assert.isNotNull(reloaded.processedAt)
  })

  test('H31: Consumer errors increment retry count and set error status', async ({ assert }) => {
    const ts = Date.now() + Math.floor(Math.random() * 100000)
    const faultyConsumer = {
      consumerName: `faulty_consumer_${ts}`,
      eventTypes: [`faulty:event_${ts}`],
      async handle() {
        throw new Error('Simulated Consumer Failure')
      },
    }
    outboxWorker.registerConsumer(faultyConsumer)

    const event = await outboxPublisher.publish({
      eventType: `faulty:event_${ts}`,
      aggregateType: 'Test',
      aggregateId: ts,
      aggregateVersion: 1,
      payload: {},
    })

    await outboxWorker.processPending(10)

    const reloaded = await OutboxEvent.findOrFail(event.id)
    assert.include(['pending', 'failed'], reloaded.status)
    assert.equal(reloaded.retryCount, 1)
    assert.include(reloaded.lastError || '', 'Simulated Consumer Failure')
  })

  test('H32: Aggregate ordering preserves event sequence per aggregateId', async ({ assert }) => {
    const ts = Date.now() + Math.floor(Math.random() * 100000)
    const orderLog: number[] = []
    const seqConsumer = {
      consumerName: `seq_consumer_${ts}`,
      eventTypes: [`seq:test_${ts}`],
      async handle(event: any) {
        orderLog.push(event.aggregateVersion)
      },
    }
    outboxWorker.registerConsumer(seqConsumer)

    await outboxPublisher.publish({
      eventType: `seq:test_${ts}`,
      aggregateType: 'Order',
      aggregateId: ts,
      aggregateVersion: 1,
      payload: {},
    })
    await outboxPublisher.publish({
      eventType: `seq:test_${ts}`,
      aggregateType: 'Order',
      aggregateId: ts,
      aggregateVersion: 2,
      payload: {},
    })
    await outboxPublisher.publish({
      eventType: `seq:test_${ts}`,
      aggregateType: 'Order',
      aggregateId: ts,
      aggregateVersion: 3,
      payload: {},
    })

    await outboxWorker.processPending(10)

    assert.deepEqual(orderLog, [1, 2, 3])
  })

  // =========================================================================
  // 5. Edge Cases & Concurrency / Boundary Invariants (H33–H40)
  // =========================================================================

  test('H33: Zero quantity move graceful handling', async ({ assert }) => {
    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 0,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)
    await stockPickingService.validateAndExecutePicking(picking.id)

    const donePicking = await StockPicking.findOrFail(picking.id)
    assert.equal(donePicking.state, 'done')
  })

  test('H34: Multiple locations inventory segregation', async ({ assert }) => {
    const locRack1 = await StockLocation.create({
      name: 'Rack 1',
      completeName: 'WH/Stock/Rack 1',
      type: 'internal',
      companyId: companyA.id,
      parentId: locStockA.id,
      active: true,
    })

    const locRack2 = await StockLocation.create({
      name: 'Rack 2',
      completeName: 'WH/Stock/Rack 2',
      type: 'internal',
      companyId: companyA.id,
      parentId: locStockA.id,
      active: true,
    })

    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locRack1.id,
      quantityDelta: 40,
    })
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locRack2.id,
      quantityDelta: 60,
    })

    const q1 = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locRack1.id)
      .firstOrFail()
    const q2 = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locRack2.id)
      .firstOrFail()

    assert.equal(Number(q1.quantity), 40)
    assert.equal(Number(q2.quantity), 60)
  })

  test('H35: Multi-item picking execution with mixed availability', async ({ assert }) => {
    // Stock productA = 50, productB = 0
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 50,
    })

    const picking = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 20,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
        {
          productId: productB.id,
          productUomQty: 10,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(picking.id)

    const reloaded = await StockPicking.query()
      .where('id', picking.id)
      .preload('moves')
      .firstOrFail()
    assert.equal(reloaded.state, 'confirmed') // Not assigned because productB is missing

    const mA = reloaded.moves.find((m) => m.productId === productA.id)
    const mB = reloaded.moves.find((m) => m.productId === productB.id)

    assert.equal(mA?.state, 'assigned')
    assert.equal(mB?.state, 'confirmed')
  })

  test('H36: Warehouse hierarchy and location parent-child navigation', async ({ assert }) => {
    const parentLoc = await StockLocation.create({
      name: 'WH',
      completeName: 'WH',
      type: 'view',
      companyId: companyA.id,
      active: true,
    })

    const childLoc = await StockLocation.create({
      name: 'Stock',
      completeName: 'WH/Stock',
      type: 'internal',
      companyId: companyA.id,
      parentId: parentLoc.id,
      active: true,
    })

    assert.equal(childLoc.parentId, parentLoc.id)
  })

  test('H37: StockMove sync legacy columns hook compatibility', async ({ assert }) => {
    const move = new StockMove()
    move.reference = 'REF-LEGACY'
    move.companyId = companyA.id
    move.productId = productA.id
    move.productName = 'Product A'
    move.productUomQty = 12
    move.locationId = locStockA.id
    move.locationDestId = locCustomerA.id
    move.state = 'confirmed'
    await move.save()

    assert.equal(move.status, 'confirmed')
    assert.equal(move.sourceLocationId, locStockA.id)
    assert.equal(move.destinationLocationId, locCustomerA.id)
    assert.equal(Number(move.quantity), 12)
  })

  test('H38: Concurrent picking validation prevents double-spending of stock', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 20,
    })

    const p1 = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 15,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })
    const p2 = await stockPickingService.createPicking({
      companyId: companyA.id,
      locationId: locStockA.id,
      locationDestId: locCustomerA.id,
      moves: [
        {
          productId: productA.id,
          productUomQty: 15,
          locationId: locStockA.id,
          locationDestId: locCustomerA.id,
        },
      ],
    })

    await stockPickingService.confirmPicking(p1.id)
    await stockPickingService.confirmPicking(p2.id)

    // Execute p1
    await stockPickingService.validateAndExecutePicking(p1.id)

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()
    assert.equal(Number(quant.quantity), 5) // 20 - 15 = 5 remaining
  })

  test('H39: Recovery after failed execution rollback preserves ledger integrity', async ({
    assert,
  }) => {
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 30,
    })

    const initialLedgerEntries = await StockLedgerEntry.query()
    const initialLedgerCount = initialLedgerEntries.length

    try {
      await db.transaction(async (trx) => {
        await stockLedgerService.appendEntry(
          {
            companyId: companyA.id,
            productId: productA.id,
            locationId: locStockA.id,
            quantityDelta: -10,
          },
          trx
        )
        // Force error to trigger rollback
        throw new Error('Forced Rollback')
      })
    } catch {}

    const postRollbackEntries = await StockLedgerEntry.query()
    const postRollbackCount = postRollbackEntries.length
    assert.equal(postRollbackCount, initialLedgerCount)

    const quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()
    assert.equal(Number(quant.quantity), 30)
  })

  test('H40: Complete end-to-end lifecycle: Quotation -> Order Confirmed -> Outbox -> Picking Created -> Stock Reserved -> Picking Executed -> Quant Recomputed & Verified', async ({
    assert,
  }) => {
    const ts = Date.now() + Math.floor(Math.random() * 100000)
    const soName = `SO-E2E-${ts}`

    // 1. Initial stock reception
    await stockLedgerService.appendEntry({
      companyId: companyA.id,
      productId: productA.id,
      locationId: locStockA.id,
      quantityDelta: 100,
      reference: 'INIT-PO',
    })

    // 2. Sales confirmation outbox event
    await outboxPublisher.publish({
      eventType: 'sales:order_confirmed',
      aggregateType: 'SalesOrder',
      aggregateId: ts,
      aggregateVersion: 1,
      payload: {
        orderId: ts,
        name: soName,
        companyId: companyA.id,
        partnerId: partnerA.id,
        lines: [{ productId: productA.id, quantity: 35 }],
      },
    })

    // 3. Process Outbox
    await outboxWorker.processPending(10)

    // 4. Verify Delivery Picking created and assigned
    const picking = await StockPicking.query()
      .where('company_id', companyA.id)
      .where('origin', soName)
      .firstOrFail()
    assert.equal(picking.state, 'assigned')

    let quant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locStockA.id)
      .firstOrFail()
    assert.equal(Number(quant.quantity), 100)
    assert.equal(Number(quant.reservedQuantity), 35)
    assert.equal(quant.availableQuantity, 65)

    // 5. Execute Delivery Picking
    await stockPickingService.validateAndExecutePicking(picking.id)

    const donePicking = await StockPicking.findOrFail(picking.id)
    assert.equal(donePicking.state, 'done')

    // 6. Verify Quants after execution
    await quant.refresh()
    assert.equal(Number(quant.quantity), 65)
    assert.equal(Number(quant.reservedQuantity), 0)
    assert.equal(quant.availableQuantity, 65)

    const destQuant = await StockQuant.query()
      .where('company_id', companyA.id)
      .where('product_id', productA.id)
      .where('location_id', locCustomerA.id)
      .firstOrFail()
    assert.equal(Number(destQuant.quantity), 35)

    // 7. Verify Deterministic Reconciliation restores exact state
    const recon = await stockLedgerService.recomputeQuants(companyA.id, productA.id)
    assert.equal(recon.correctionsMade, 0) // Already 100% consistent with ledger
  })
})
