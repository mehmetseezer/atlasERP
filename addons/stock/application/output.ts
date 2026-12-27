/** Transfer belgesi yazdırma kaydı (Modül Kitapçığı 03 "Yazdırma"): yazdırma etkinlik akışına düşer. */
import { NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration } from '@atlas/sdk'
import { RecordTransferPrint, type StockLetterheadDto } from '../contracts/index.ts'
import { TRANSFER, TRANSFER_RESOURCE, type StockDeps } from './deps.ts'

export function outputCommandHandlers(deps: StockDeps) {
  const print: CommandHandlerRegistration<{ id: string }, StockLetterheadDto> = {
    command: RecordTransferPrint,
    access: TRANSFER.read,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const t = await deps.t.transfers.findOne({ id: input.id })
      if (!t) throw new NotFoundError(__('Transfer emri bulunamadı.'))
      await ctx.activity.note(TRANSFER_RESOURCE, t.id, sourceText('Yazdırıldı.'))
      ctx.audit.resource(TRANSFER_RESOURCE, t.id)
      return deps.catalog.company()
    },
  }
  return [print]
}
