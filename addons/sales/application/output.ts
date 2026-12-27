/** Belge yazdırma kaydı (Modül Kitapçığı 03 "Yazdırma"): yazdırma bir olaydır, etkinlik akışına düşer. */
import { NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration } from '@atlas/sdk'
import { RecordOrderPrint, RecordQuotationPrint, type LetterheadDto } from '../contracts/index.ts'
import { ORDER_RESOURCE, O_READ, QUOTATION_RESOURCE, Q_READ, type SalesDeps } from './deps.ts'

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function outputCommandHandlers(deps: SalesDeps) {
  const quotation: CommandHandlerRegistration<{ id: string }, LetterheadDto> = {
    command: RecordQuotationPrint,
    access: Q_READ,
    validate: readId,
    async handle(input, ctx) {
      const q = await deps.t.quotations.findOne({ id: input.id })
      if (!q) throw new NotFoundError(__('Teklif bulunamadı.'))
      await ctx.activity.note(QUOTATION_RESOURCE, q.id, sourceText('Yazdırıldı.'))
      ctx.audit.resource(QUOTATION_RESOURCE, q.id)
      return deps.refs.company()
    },
  }
  const order: CommandHandlerRegistration<{ id: string }, LetterheadDto> = {
    command: RecordOrderPrint,
    access: O_READ,
    validate: readId,
    async handle(input, ctx) {
      const o = await deps.t.orders.findOne({ id: input.id })
      if (!o) throw new NotFoundError(__('Sipariş bulunamadı.'))
      await ctx.activity.note(ORDER_RESOURCE, o.id, sourceText('Yazdırıldı.'))
      ctx.audit.resource(ORDER_RESOURCE, o.id)
      return deps.refs.company()
    },
  }
  return [quotation, order]
}
