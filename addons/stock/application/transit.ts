/** Yoldaki malın teslim alınmayan kısmı (ADR-0079): gönderen depoya geri yazılır ya da kayıp olarak stoktan düşer. */
import { ConflictError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext } from '@atlas/sdk'
import { ReturnFromTransit, ValuationPostedV1, WriteOffTransit, type TransferDto } from '../contracts/index.ts'
import { QTY, parse } from '../domain/decimal.ts'
import { ADJUSTMENT, TRANSFER, TRANSFER_RESOURCE, type StockDeps } from './deps.ts'
import { postMove, type PostedMove } from './moves.ts'
import { release } from './reservations.ts'
import type { LocationRow, TransferRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { locationMap } from './stock-queries.ts'
import { load, promoteWaiting, setStatus, toDto, today } from './transfers.ts'

type Ctx = HandlerContext

async function close(deps: StockDeps, ctx: Ctx, id: string, outcome: 'returned' | 'lost'): Promise<TransferRow> {
  const t = await load(deps, id, true)
  if (t.stage !== 'transit' || t.status !== 'ready') throw new ConflictError(__('{number} yolda bekleyen bir mal değil.', { number: t.number }))
  const s = await loadSettings(deps)
  const all = await locationMap(deps)
  const origin = await load(deps, t.origin_transfer_id!)
  const sent = await deps.t.transferLines.find({ transfer_id: origin.id })
  const loss = [...all.values()].find((l) => l.system_key === 'inventory_loss')
  if (!loss) throw new ConflictError(__('Sayım farkı lokasyonu bulunamadı; depo tanımını kontrol edin.'))
  const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l]))
  const posted: PostedMove[] = []
  for (const line of await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] })) {
    const back = all.get(sent.find((l) => l.variant_id === line.variant_id)?.from_location_id ?? origin.from_location_id) as LocationRow
    const product = await deps.catalog.product(line.variant_id)
    for (const r of await release(deps, ctx, { transfer_line_id: line.id }, 'consumed'))
      posted.push(
        await postMove(deps, ctx, s, {
          variantId: line.variant_id,
          productLabel: product ? `${product.code} ${product.name}` : line.variant_id,
          qty: parse(r.qty, QTY),
          from: all.get(r.location_id)!,
          to: outcome === 'lost' ? loss : back,
          lot: r.lot_id ? (lots.get(r.lot_id) ?? null) : null,
          ownerId: t.owner_id,
          date: today(ctx),
          transferId: t.id,
          transferLineId: line.id,
          reason: outcome === 'lost' ? sourceText('{number} yolda kayıp', { number: origin.number }) : sourceText('{number} yoldan geri dönüş', { number: origin.number }),
        })
      )
  }
  const entries = posted.flatMap((p) => p.valuations)
  if (entries.length)
    ctx.publish(ValuationPostedV1, {
      transferId: t.id,
      documentNo: t.number,
      date: today(ctx),
      currencyCode: await deps.catalog.currencyCode(),
      entries: entries.map((v) => ({ valuationId: v.id, moveId: v.move_id, variantId: v.variant_id, qty: v.qty, value: v.value, accountRole: v.account_role })),
    })
  const note = outcome === 'lost' ? sourceText('Teslim alınmayan mal kayıp yazıldı.') : sourceText('Teslim alınmayan mal gönderen depoya geri yazıldı.')
  for (const x of [t.id, origin.id]) await ctx.activity.note(TRANSFER_RESOURCE, x, note)
  const closed = await setStatus(deps, ctx, t, 'cancelled')
  if (outcome === 'returned') await promoteWaiting(deps, ctx, s, origin.warehouse_id)
  return closed
}

export function transitCommandHandlers(deps: StockDeps) {
  const handler = (command: typeof ReturnFromTransit, access: { permission: string }, outcome: 'returned' | 'lost'): CommandHandlerRegistration<{ id: string }, TransferDto> => ({
    command,
    access,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    handle: async (input, ctx) => toDto(deps, await close(deps, ctx, input.id, outcome)),
  })
  return [handler(ReturnFromTransit, TRANSFER.cancel, 'returned'), handler(WriteOffTransit, ADJUSTMENT.approve, 'lost')]
}
