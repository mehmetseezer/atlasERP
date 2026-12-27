/** Stok dönem kilidi (iş kuralı 9): kilitli ay ve öncesine hareket yazılamaz. Kilit, maliyet kapanışından önce de konabilir. */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { InputReader, localDate, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListStockPeriodLocks, LockStockPeriod, UnlockStockPeriod, type PeriodLockDto } from '../contracts/index.ts'
import { VALUATION_CLOSE, VALUATION_READ, type StockDeps } from './deps.ts'

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/
const LOCK_RESOURCE = 'stock.period-lock'

const readPeriod = (input: unknown) => {
  const r = new InputReader(input)
  const period = r.text('period', { required: true, pattern: PERIOD, patternMessage: __('YYYY-AA biçiminde ay') }) ?? ''
  r.done()
  return { period }
}

export function periodLockHandlers(deps: StockDeps) {
  const list = async (): Promise<PeriodLockDto[]> => {
    const rows = await deps.t.periodLocks.find({}, { orderBy: [['period', 'desc']] })
    const closed = (await deps.t.costClosings.find({}, { orderBy: [['period', 'desc']], limit: 1 }))[0]?.period ?? ''
    return rows.map((l, i) => ({ id: l.id, period: l.period, lockedBy: l.locked_by, lockedAt: l.locked_at, canUnlock: i === 0 && l.period > closed }))
  }
  const query: QueryHandlerRegistration<Record<string, never>, PeriodLockDto[]> = { query: ListStockPeriodLocks, access: VALUATION_READ, handle: list }
  const lock: CommandHandlerRegistration<{ period: string }, PeriodLockDto> = {
    command: LockStockPeriod,
    access: VALUATION_CLOSE,
    validate: readPeriod,
    async handle(input, ctx) {
      if (input.period >= localDate(ctx.now()).slice(0, 7)) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'period', message: __('yalnızca bitmiş bir ay kilitlenir') }])
      const last = (await list())[0]
      if (last && input.period <= last.period) throw new ConflictError(__('{period} ve öncesi zaten kilitli.', { period: last.period }))
      const id = ctx.newId()
      await deps.t.periodLocks.insert({ id, company_id: ctx.companyId!, period: input.period, locked_by: ctx.principal?.userId ?? null, locked_at: ctx.now().toISOString() })
      ctx.audit.resource(LOCK_RESOURCE, id)
      return (await list()).find((l) => l.id === id)!
    },
  }
  const unlock: CommandHandlerRegistration<{ period: string }, void> = {
    command: UnlockStockPeriod,
    access: VALUATION_CLOSE,
    validate: readPeriod,
    async handle(input, ctx) {
      const found = (await list()).find((l) => l.period === input.period)
      if (!found) throw new NotFoundError(__('{period} kilitli değil.', { period: input.period }))
      if (!found.canUnlock) throw new ConflictError(__('{period} kilidi açılamaz: önce sonraki kilit açılmalı ve ayın maliyet kapanışı yapılmamış olmalı.', { period: input.period }))
      await deps.t.periodLocks.delete({ id: found.id })
      ctx.audit.resource(LOCK_RESOURCE, found.id)
    },
  }
  return { queries: [query], commands: [lock, unlock] }
}
