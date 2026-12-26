/** Ekstre satırı ile belgesi arasındaki bağ: iptal edilen belgenin satırı yeniden eşleşmemiş olur. */
import type { HandlerContext } from '@atlas/sdk'
import type { FinanceDeps } from './deps.ts'

/** Ekstrenin durumu satırlarından çıkar: işlem görmemiş, sürüyor, bitti. */
export async function touchStatement(deps: FinanceDeps, ctx: Pick<HandlerContext, 'now'>, id: string): Promise<void> {
  const [total, unmatched, suggested] = await Promise.all([
    deps.t.bankLines.count({ statement_id: id }),
    deps.t.bankLines.count({ statement_id: id, match_status: 'unmatched' }),
    deps.t.bankLines.count({ statement_id: id, match_status: 'suggested' }),
  ])
  const open = unmatched + suggested
  await deps.t.bankStatements.update(
    { id },
    { status: open === 0 ? 'done' : open === total ? 'imported' : 'reconciling', updated_at: ctx.now().toISOString() }
  )
}

export async function releaseBankLines(deps: FinanceDeps, ctx: Pick<HandlerContext, 'now'>, docId: string): Promise<void> {
  const lines = await deps.t.bankLines.find({ doc_id: docId, match_status: 'matched' })
  for (const line of lines)
    await deps.t.bankLines.updateVersioned({ id: line.id }, line.version, {
      match_status: 'unmatched',
      move_id: null,
      doc_type: '',
      doc_id: '',
      doc_no: '',
      updated_at: ctx.now().toISOString(),
    })
  for (const id of new Set(lines.map((l) => l.statement_id))) await touchStatement(deps, ctx, id)
}
