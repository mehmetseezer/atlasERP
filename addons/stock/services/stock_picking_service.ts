import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { DateTime } from 'luxon'
import StockPicking, { type PickingType } from '../models/stock_picking.ts'
import StockMove from '../models/stock_move.ts'
import StockMoveLine from '../models/stock_move_line.ts'
import StockReservation from '../models/stock_reservation.ts'
import stockLedgerService from './stock_ledger_service.ts'
import stockReservationService from './stock_reservation_service.ts'

export interface CreatePickingMoveDTO {
  productId: number
  productName?: string
  productUomQty: number
  productUom?: number | null
  locationId: number
  locationDestId: number
  lotId?: number | null
}

export interface CreatePickingDTO {
  companyId: number
  name?: string
  origin?: string | null
  pickingType?: PickingType
  partnerId?: number | null
  locationId: number
  locationDestId: number
  moves: CreatePickingMoveDTO[]
}

export class StockPickingService {
  /**
   * 📋 Creates a new StockPicking along with its StockMoves.
   */
  async createPicking(
    dto: CreatePickingDTO,
    externalTrx?: TransactionClientContract
  ): Promise<StockPicking> {
    const execute = async (trx: TransactionClientContract): Promise<StockPicking> => {
      const pickingName =
        dto.name ||
        `WH/OUT/${DateTime.now().toFormat('yyyyMMdd-HHmmss')}-${Math.floor(Math.random() * 1000)}`

      const picking = new StockPicking()
      picking.name = pickingName
      picking.companyId = dto.companyId
      picking.origin = dto.origin ?? null
      picking.pickingType = dto.pickingType || 'outgoing'
      picking.partnerId = dto.partnerId ?? null
      picking.locationId = dto.locationId
      picking.locationDestId = dto.locationDestId
      picking.state = 'draft'
      picking.version = 1
      picking.useTransaction(trx)
      await picking.save()

      for (let i = 0; i < dto.moves.length; i++) {
        const m = dto.moves[i]
        const move = new StockMove()
        move.name = `${picking.name}/M${i + 1}`
        move.reference = picking.origin || picking.name
        move.companyId = dto.companyId
        move.pickingId = picking.id
        move.productId = m.productId
        move.productName = m.productName || `Product #${m.productId}`
        move.productUomQty = m.productUomQty
        move.quantity = m.productUomQty
        move.quantityDone = 0
        move.productUom = m.productUom ?? null
        move.locationId = m.locationId || picking.locationId
        move.locationDestId = m.locationDestId || picking.locationDestId
        move.sourceLocationId = move.locationId
        move.destinationLocationId = move.locationDestId
        move.lotId = m.lotId ?? null
        move.state = 'draft'
        move.status = 'draft'
        move.version = 1
        move.useTransaction(trx)
        await move.save()
      }

      return picking
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }

  /**
   * ⚡ Confirms a StockPicking and attempts stock reservations for all underlying moves.
   */
  async confirmPicking(
    pickingId: number,
    externalTrx?: TransactionClientContract
  ): Promise<StockPicking> {
    const execute = async (trx: TransactionClientContract): Promise<StockPicking> => {
      const picking = await StockPicking.query({ client: trx })
        .where('id', pickingId)
        .preload('moves')
        .forUpdate()
        .firstOrFail()

      if (picking.state !== 'draft') {
        return picking
      }

      let allAssigned = true

      for (const move of picking.moves) {
        move.state = 'confirmed'
        move.status = 'confirmed'
        move.useTransaction(trx)
        await move.save()

        // Attempt reservation
        const resResult = await stockReservationService.reserveMove(move.id, trx)
        if (!resResult.success) {
          allAssigned = false
        }
      }

      picking.state = allAssigned ? 'assigned' : 'confirmed'
      picking.version = (picking.version || 0) + 1
      picking.useTransaction(trx)
      await picking.save()

      return picking
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }

  /**
   * 🎯 Assigns picking (re-checks stock availability and reservation).
   */
  async assignPicking(
    pickingId: number,
    externalTrx?: TransactionClientContract
  ): Promise<StockPicking> {
    const execute = async (trx: TransactionClientContract): Promise<StockPicking> => {
      const picking = await StockPicking.query({ client: trx })
        .where('id', pickingId)
        .preload('moves')
        .forUpdate()
        .firstOrFail()

      if (picking.state === 'done' || picking.state === 'cancelled') {
        throw new Error(`Cannot assign picking in state '${picking.state}'`)
      }

      let allAssigned = true

      for (const move of picking.moves) {
        const resResult = await stockReservationService.reserveMove(move.id, trx)
        if (!resResult.success) {
          allAssigned = false
        }
      }

      picking.state = allAssigned ? 'assigned' : 'confirmed'
      picking.version = (picking.version || 0) + 1
      picking.useTransaction(trx)
      await picking.save()

      return picking
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }

  /**
   * 🚀 Validates and atomically executes picking:
   * 1. Lock picking and underlying records.
   * 2. Physical execution breakdown (StockMoveLine).
   * 3. Append Double-Entry Physical Ledger entries (-source, +destination).
   * 4. Atomic StockQuant updates.
   * 5. Transition reservations (status: 'consumed').
   * 6. Mark moves and picking as 'done'.
   */
  async validateAndExecutePicking(
    pickingId: number,
    externalTrx?: TransactionClientContract
  ): Promise<StockPicking> {
    const execute = async (trx: TransactionClientContract): Promise<StockPicking> => {
      const picking = await StockPicking.query({ client: trx })
        .where('id', pickingId)
        .preload('moves', (mQuery) => {
          mQuery.preload('moveLines').preload('reservations')
        })
        .forUpdate()
        .firstOrFail()

      if (picking.state === 'done') {
        return picking
      }
      if (picking.state === 'cancelled') {
        throw new Error(`Cannot execute cancelled picking #${picking.name}`)
      }

      for (const move of picking.moves) {
        let moveLines: StockMoveLine[] = [...(move.moveLines || [])]

        // If no move lines were explicitly prepared, derive them from active reservations or move definition
        if (moveLines.length === 0) {
          const activeReservations = await StockReservation.query({ client: trx })
            .where('stock_move_id', move.id)
            .where('status', 'active')
            .preload('stockQuant')

          if (activeReservations.length > 0) {
            moveLines = []
            for (const res of activeReservations) {
              const ml = new StockMoveLine()
              ml.moveId = move.id
              ml.pickingId = picking.id
              ml.productId = move.productId
              ml.locationId = res.stockQuant?.locationId || move.locationId
              ml.locationDestId = move.locationDestId
              ml.quantity = Number(res.quantity)
              ml.uomId = move.productUom
              ml.lotId = res.stockQuant?.lotId || move.lotId
              ml.state = 'confirmed'
              ml.useTransaction(trx)
              await ml.save()
              moveLines.push(ml)
            }
          } else {
            // Unreserved direct execution line
            const ml = new StockMoveLine()
            ml.moveId = move.id
            ml.pickingId = picking.id
            ml.productId = move.productId
            ml.locationId = move.locationId
            ml.locationDestId = move.locationDestId
            ml.quantity = Number(move.productUomQty || move.quantity)
            ml.uomId = move.productUom
            ml.lotId = move.lotId
            ml.state = 'confirmed'
            ml.useTransaction(trx)
            await ml.save()
            moveLines = [ml]
          }
        }

        // Execute physical movement for each move line
        for (const ml of moveLines) {
          const qty = Number(ml.quantity)
          if (qty <= 0) continue

          // 1. Source Location: Negative Delta (-qty)
          await stockLedgerService.appendEntry(
            {
              companyId: picking.companyId,
              productId: ml.productId,
              locationId: ml.locationId,
              lotId: ml.lotId,
              quantityDelta: -qty,
              moveLineId: ml.id,
              reference: `${picking.name} - Out`,
            },
            trx
          )

          // 2. Destination Location: Positive Delta (+qty)
          await stockLedgerService.appendEntry(
            {
              companyId: picking.companyId,
              productId: ml.productId,
              locationId: ml.locationDestId,
              lotId: ml.lotId,
              quantityDelta: +qty,
              moveLineId: ml.id,
              reference: `${picking.name} - In`,
            },
            trx
          )

          ml.state = 'done'
          ml.executedAt = DateTime.now()
          ml.useTransaction(trx)
          await ml.save()
        }

        // Consume all active reservations for this move
        await stockReservationService.consumeReservations(move.id, trx)

        // Mark move as done
        move.state = 'done'
        move.status = 'done'
        move.quantityDone = move.productUomQty || move.quantity
        move.doneDate = DateTime.now()
        move.version = (move.version || 0) + 1
        move.useTransaction(trx)
        await move.save()
      }

      // Mark picking as done
      picking.state = 'done'
      picking.dateDone = DateTime.now()
      picking.version = (picking.version || 0) + 1
      picking.useTransaction(trx)
      await picking.save()

      return picking
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }

  /**
   * ❌ Cancels a picking and releases its reservations.
   * Invariant: Completed (done) pickings CANNOT be cancelled; physical return is required.
   */
  async cancelPicking(
    pickingId: number,
    externalTrx?: TransactionClientContract
  ): Promise<StockPicking> {
    const execute = async (trx: TransactionClientContract): Promise<StockPicking> => {
      const picking = await StockPicking.query({ client: trx })
        .where('id', pickingId)
        .preload('moves')
        .forUpdate()
        .firstOrFail()

      if (picking.state === 'done') {
        throw new Error(
          `Cannot cancel completed picking #${picking.name}. Completed moves are immutable in the ledger. A return picking must be created.`
        )
      }

      for (const move of picking.moves) {
        await stockReservationService.releaseReservations(move.id, trx)
        move.state = 'cancelled'
        move.status = 'cancelled'
        move.version = (move.version || 0) + 1
        move.useTransaction(trx)
        await move.save()
      }

      picking.state = 'cancelled'
      picking.version = (picking.version || 0) + 1
      picking.useTransaction(trx)
      await picking.save()

      return picking
    }

    if (externalTrx) {
      return execute(externalTrx)
    } else {
      return db.transaction(execute)
    }
  }
}

export default new StockPickingService()
