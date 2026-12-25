/**
 * Vardiyalar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  matchesAny,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
  type TableFilter,
} from '@atlas/sdk'
import {
  CreateShift,
  DeleteShift,
  GetShift,
  ListShifts,
  PageShifts,
  UpdateShift,
  type ShiftStatus,
  type ShiftDto,
  type ShiftInput,
} from '../contracts/index.ts'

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
const CREATE = { permission: 'pos.shift.create' } as const
const UPDATE = { permission: 'pos.shift.update' } as const
const DELETE = { permission: 'pos.shift.delete' } as const
const RESOURCE = 'pos.shift'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ShiftSequence = {
  code: RESOURCE,
  pattern: 'VR-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Vardiya',
} as const
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/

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

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readShiftInput(r: InputReader): ShiftInput {
  const registerId = r.text('registerId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const storeId = r.text('storeId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const cashierId = r.text('cashierId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const openingCash = r.text('openingCash', { required: true, max: 20, pattern: DECIMAL, patternMessage: 'en çok 4 ondalıklı sayı' })?.replace(',', '.') || undefined
  r.range('openingCash', openingCash, { min: '0' })
  const note = r.text('note', { max: 200 }) ?? ''
  return {
    registerId: registerId as string,
    storeId: storeId as string,
    cashierId: cashierId as string,
    openingCash: openingCash as string,
    note,
  }
}

const columnsOf = (input: ShiftInput) => ({
    register_id: input.registerId,
    store_id: input.storeId,
    cashier_id: input.cashierId,
    opening_cash: input.openingCash,
    note: input.note ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/shift-refs.ts). */
export interface ShiftRefs {
  registerId(id: string): Promise<unknown>
  storeId(id: string): Promise<unknown>
  cashierId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: ShiftRefs, input: ShiftInput, before?: ShiftRow, me?: string | null) {
  const links = [
    { path: 'registerId', value: input.registerId, old: before?.register_id, find: refs.registerId },
    { path: 'storeId', value: input.storeId, old: before?.store_id, find: refs.storeId },
    { path: 'cashierId', value: input.cashierId, old: before?.cashier_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.cashierId(id)) },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: 'kayıt bulunamadı' })
  }
  if (issues.length) throw new ValidationError('Geçersiz girdi', issues)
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

/**
 * Tümünü görme izni olmayan kullanıcı kaydı kendine ya da ortak ekibindeki birine verir, yalnızca kendi ekiplerinden birine
 * taşır. Sahip boş bırakılırsa kayıt ekibin sırasında kalır; ekibi de yoksa kullanıcının olur.
 */
async function assignOwner<T extends Pick<ShiftInput, 'cashierId' | 'storeId'>>(ctx: HandlerContext, teams: ShiftTeams, input: T, before?: ShiftRow): Promise<T> {
  const me = ctx.principal?.userId
  if (!me || ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return input
  const mine = await teams.ofUser(me)
  const group = input.storeId
  const owner = input.cashierId
  if (group && group !== before?.store_id && !mine.includes(group))
    throw new ValidationError('Geçersiz girdi', [{ path: 'storeId', message: 'yalnızca kendi ekibinizi seçebilirsiniz' }])
  if (!owner) return group || (before && !before.cashier_id) ? input : { ...input, cashierId: me }
  if (owner === me || owner === before?.cashier_id) return input
  if (group && mine.includes(group) && (await teams.ofUser(owner)).includes(group)) return input
  throw new ValidationError('Geçersiz girdi', [{ path: 'cashierId', message: 'kaydı yalnızca kendinize ya da ortak ekibinizdeki birine verebilirsiniz' }])
}

/** Geçmişte görünen alan farkı */
export const shiftChanges = (before: ShiftRow, after: ShiftRow) =>
  auditDiff({ ...toShift(before) }, { ...toShift(after) }, ['registerId', 'storeId', 'cashierId', 'status', 'openedAt', 'openingCash', 'closedAt', 'expectedCash', 'countedCash', 'difference', 'approvedById', 'zReportNo', 'receiptCount', 'salesTotal', 'returnTotal', 'cashTotal', 'cardTotal', 'giftTotal', 'invoiceId', 'returnInvoiceId', 'postError', 'note'])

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
      if (!row || !(await visibleShift(ctx, teams))(row)) throw new NotFoundError('Vardiya bulunamadı.')
      return toShift(row)
    },
  }
  return [list, page, get]
}

export function shiftCommandHandlers(table: ScopedTable<ShiftRow>, refs: ShiftRefs, teams: ShiftTeams) {
  const create: CommandHandlerRegistration<ShiftInput, ShiftDto> = {
    command: CreateShift,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readShiftInput(r)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = await assignOwner(ctx, teams, given)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: ShiftRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ShiftSequence.code),
        ...columnsOf(input),
        status: null,
        opened_at: '',
        closed_at: '',
        expected_cash: null,
        counted_cash: null,
        difference: null,
        approved_by_id: null,
        z_report_no: '',
        receipt_count: null,
        sales_total: null,
        return_total: null,
        cash_total: null,
        card_total: null,
        gift_total: null,
        invoice_id: null,
        return_invoice_id: null,
        post_error: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toShift(row)
    },
  }

  const update: CommandHandlerRegistration<ShiftInput & { id: string; version: number }, ShiftDto> = {
    command: UpdateShift,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readShiftInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleShift(ctx, teams))(before)) throw new NotFoundError('Vardiya bulunamadı.')
      const input = await assignOwner(ctx, teams, given, before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ShiftRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, shiftChanges(before, after))
      return toShift(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteShift,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleShift(ctx, teams))(row)) throw new NotFoundError('Vardiya bulunamadı.')
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
