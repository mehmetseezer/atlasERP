/**
 * Vardiyalar: liste ve kayıt (üreten: atlas make:entity). Vardiya kasa ekranından açılır ve kapanır
 * (shift-operations.ts); kayıt elle açılmaz, değiştirilmez, silinmez.
 */
import { NotFoundError, __, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  matchesAny,
  pageInput,
  tablePage,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import { GetShift, ListShifts, PageShifts, type ShiftDto, type ShiftStatus } from '../contracts/index.ts'

export type ShiftRow = {
  id: string
  company_id: string
  number: string
  register_id: string
  store_id: string
  cashier_id: string
  status: string | null
  opened_at: string
  opening_cash: string
  closed_at: string
  expected_cash: string | null
  counted_cash: string | null
  difference: string | null
  approved_by_id: string | null
  z_report_no: string
  receipt_count: number | null
  sales_total: string | null
  return_total: string | null
  cash_total: string | null
  card_total: string | null
  gift_total: string | null
  invoice_id: string | null
  return_invoice_id: string | null
  post_error: string
  note: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'pos.shift.read' } as const
const RESOURCE = 'pos.shift'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ShiftSequence = translated({
  code: RESOURCE,
  pattern: 'VR-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Vardiya',
} as const)

export function toShift(r: ShiftRow): ShiftDto {
  return {
    id: r.id,
    number: r.number,
    registerId: r.register_id,
    storeId: r.store_id,
    cashierId: r.cashier_id,
    status: r.status as ShiftStatus | null,
    openedAt: r.opened_at,
    openingCash: r.opening_cash,
    closedAt: r.closed_at,
    expectedCash: r.expected_cash,
    countedCash: r.counted_cash,
    difference: r.difference,
    approvedById: r.approved_by_id,
    zReportNo: r.z_report_no,
    receiptCount: r.receipt_count,
    salesTotal: r.sales_total,
    returnTotal: r.return_total,
    cashTotal: r.cash_total,
    cardTotal: r.card_total,
    giftTotal: r.gift_total,
    invoiceId: r.invoice_id,
    returnInvoiceId: r.return_invoice_id,
    postError: r.post_error,
    note: r.note,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

const READ_ALL = 'pos.shift.read-all'

/** Kullanıcının üyesi ya da lideri olduğu ekipler; composition root bağlar (infrastructure/adapters/shift-teams.ts). */
export interface ShiftTeams {
  ofUser(userId: string): Promise<readonly string[]>
}

/**
 * Kayıt kuralı "kendi ve ekibinin kayıtları": pos.shift.read-all izni olmayan kullanıcı kendisinin ve
 * ekiplerinin kayıtlarını görür; öbür kayıtlar yokmuş gibi davranılır (404).
 */
async function shiftScope(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: ShiftTeams): Promise<Array<TableFilter<ShiftRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  if (!me) return []
  return [{ cashier_id: me }, { store_id: { in: [...(await teams.ofUser(me))] } }]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleShift(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: ShiftTeams): Promise<(row: Pick<ShiftRow, 'cashier_id' | 'store_id'>) => boolean> {
  const scope = await shiftScope(ctx, teams)
  return (row) => matchesAny<ShiftRow>(scope, row)
}

export function shiftQueryHandlers(table: ScopedTable<ShiftRow>, teams: ShiftTeams) {
  const list: QueryHandlerRegistration<Record<string, never>, ShiftDto[]> = {
    query: ListShifts,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleShift(ctx, teams)).map(toShift)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ShiftDto>> = {
    query: PageShifts,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await shiftScope(ctx, teams)], views: { mine: [{ cashier_id: ctx.principal?.userId ?? '' }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', registerId: 'register_id', storeId: 'store_id', cashierId: 'cashier_id', openedAt: 'opened_at' }
      )
      return { ...found, rows: found.rows.map(toShift) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ShiftDto> = {
    query: GetShift,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleShift(ctx, teams))(row)) throw new NotFoundError(__('Vardiya bulunamadı.'))
      return toShift(row)
    },
  }
  return [list, page, get]
}
