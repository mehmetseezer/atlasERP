/**
 * Fişler: liste, kayıt ve not (üreten: atlas make:entity). Fişi kasa ekranı açar (sale.ts, returns.ts, gift-cards.ts).
 */
import { NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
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
  GetReceipt,
  ListReceipts,
  PageReceipts,
  UpdateReceipt,
  type ReceiptKind,
  type ReceiptStatus,
  type ReceiptDto,
  type ReceiptInput,
} from '../contracts/index.ts'
import type { ShiftRow } from './shift.ts'

export type ReceiptRow = {
  id: string
  company_id: string
  number: string
  kind: string | null
  status: string | null
  shift_id: string | null
  register_id: string | null
  store_id: string
  cashier_id: string
  partner_id: string | null
  sold_on: string | null
  sold_at: string
  subtotal: string | null
  discount_total: string | null
  tax_total: string | null
  total: string | null
  ecr_receipt_no: string
  ecr_status: string
  earchive_no: string
  original_id: string
  gift_card_id: string
  approved_by_id: string
  offline: number
  offline_uuid: string
  buyer: string
  review_note: string
  notes: string
  /** Stok hareketi fişle birlikte yapıldı */
  stock_moved: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'pos.receipt.read' } as const
const UPDATE = { permission: 'pos.receipt.update' } as const
const RESOURCE = 'pos.receipt'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ReceiptSequence = translated({
  code: RESOURCE,
  pattern: 'PF-{YYYY}-{SEQ:6}',
  reset: 'yearly',
  label: 'Fiş',
} as const)


export function toReceipt(r: ReceiptRow): ReceiptDto {
  return {
    id: r.id,
    number: r.number,
    kind: r.kind as ReceiptKind | null,
    status: r.status as ReceiptStatus | null,
    shiftId: r.shift_id,
    registerId: r.register_id,
    storeId: r.store_id,
    cashierId: r.cashier_id,
    partnerId: r.partner_id,
    soldOn: r.sold_on,
    soldAt: r.sold_at,
    subtotal: r.subtotal,
    discountTotal: r.discount_total,
    taxTotal: r.tax_total,
    total: r.total,
    ecrReceiptNo: r.ecr_receipt_no,
    ecrStatus: r.ecr_status,
    earchiveNo: r.earchive_no,
    originalId: r.original_id,
    giftCardId: r.gift_card_id,
    approvedById: r.approved_by_id,
    offline: r.offline === 1,
    offlineUuid: r.offline_uuid,
    buyer: r.buyer,
    reviewNote: r.review_note,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends ReceiptInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

const READ_ALL = 'pos.receipt.read-all'

/** Kullanıcının üyesi ya da lideri olduğu ekipler; composition root bağlar (infrastructure/adapters/receipt-teams.ts). */
export interface ReceiptTeams {
  ofUser(userId: string): Promise<readonly string[]>
}

/**
 * Kayıt kuralı "kendi ve ekibinin kayıtları": pos.receipt.read-all izni olmayan kullanıcı kendisinin ve
 * ekiplerinin kayıtlarını görür; öbür kayıtlar yokmuş gibi davranılır (404).
 */
async function receiptScope(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: ReceiptTeams): Promise<Array<TableFilter<ReceiptRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  if (!me) return []
  return [{ cashier_id: me }, { store_id: { in: [...(await teams.ofUser(me))] } }]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleReceipt(ctx: Pick<HandlerContext, 'principal' | 'can'>, teams: ReceiptTeams): Promise<(row: Pick<ReceiptRow, 'cashier_id' | 'store_id'>) => boolean> {
  const scope = await receiptScope(ctx, teams)
  return (row) => matchesAny<ReceiptRow>(scope, row)
}

export function receiptQueryHandlers(table: ScopedTable<ReceiptRow>, shifts: ScopedTable<ShiftRow>, teams: ReceiptTeams) {
  const list: QueryHandlerRegistration<Record<string, never>, ReceiptDto[]> = {
    query: ListReceipts,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleReceipt(ctx, teams)).map(toReceipt)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ReceiptDto>> = {
    query: PageReceipts,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await receiptScope(ctx, teams)], views: { mine: [{ cashier_id: ctx.principal?.userId ?? '' }] }, orderBy: [['created_at', 'desc']] },
        grid,
        {
          number: 'number',
          kind: 'kind',
          status: 'status',
          registerId: 'register_id',
          storeId: 'store_id',
          cashierId: 'cashier_id',
          soldOn: 'sold_on',
          // Vardiya numarayla aranır.
          shift: async ({ term }) => [{ shift_id: { in: (await shifts.select({ where: { number: { startsWith: term } } })).map((s) => s.id) } }],
        }
      )
      return { ...found, rows: found.rows.map(toReceipt) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ReceiptDto> = {
    query: GetReceipt,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleReceipt(ctx, teams))(row)) throw new NotFoundError(__('Fiş bulunamadı.'))
      return toReceipt(row)
    },
  }
  return [list, page, get]
}

/** Fişte sonradan yalnızca not ve özel alanlar değişir; tutar, ödeme ve belge kasa işlemlerinindir. */
export function receiptCommandHandlers(table: ScopedTable<ReceiptRow>, teams: ReceiptTeams) {
  const update: CommandHandlerRegistration<ReceiptInput & { id: string; version: number }, ReceiptDto> = {
    command: UpdateReceipt,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom({ notes: r.text('notes', { max: 2000 }) ?? '' }, input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleReceipt(ctx, teams))(before)) throw new NotFoundError(__('Fiş bulunamadı.'))
      const patch = { notes: input.notes ?? '', updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, before.id, auditDiff({ notes: before.notes }, { notes: patch.notes }, ['notes']))
      return toReceipt({ ...before, ...patch, version })
    },
  }
  return [update]
}
