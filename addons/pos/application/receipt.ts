/**
 * Fişler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateReceipt,
  DeleteReceipt,
  GetReceipt,
  ListReceipts,
  PageReceipts,
  UpdateReceipt,
  type ReceiptKind,
  type ReceiptStatus,
  type ReceiptDto,
  type ReceiptInput,
} from '../contracts/index.ts'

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
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'pos.receipt.read' } as const
const CREATE = { permission: 'pos.receipt.create' } as const
const UPDATE = { permission: 'pos.receipt.update' } as const
const DELETE = { permission: 'pos.receipt.delete' } as const
const RESOURCE = 'pos.receipt'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ReceiptSequence = {
  code: RESOURCE,
  pattern: 'PF-{YYYY}-{SEQ:6}',
  reset: 'yearly',
  label: 'Fiş',
} as const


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

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readReceiptInput(r: InputReader): ReceiptInput {
  const storeId = r.text('storeId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const cashierId = r.text('cashierId', { required: true, pattern: ID, patternMessage: 'listeden bir kayıt seçin' }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    storeId: storeId as string,
    cashierId: cashierId as string,
    notes,
  }
}

const columnsOf = (input: ReceiptInput) => ({
    store_id: input.storeId,
    cashier_id: input.cashierId,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends ReceiptInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError('Geçersiz girdi', [{ path: 'custom', message: 'alan kodu → değer nesnesi olmalı' }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/receipt-refs.ts). */
export interface ReceiptRefs {
  storeId(id: string): Promise<unknown>
  cashierId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: ReceiptRefs, input: ReceiptInput, before?: ReceiptRow, me?: string | null) {
  const links = [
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

/**
 * Tümünü görme izni olmayan kullanıcı kaydı kendine ya da ortak ekibindeki birine verir, yalnızca kendi ekiplerinden birine
 * taşır. Sahip boş bırakılırsa kayıt ekibin sırasında kalır; ekibi de yoksa kullanıcının olur.
 */
async function assignOwner<T extends Pick<ReceiptInput, 'cashierId' | 'storeId'>>(ctx: HandlerContext, teams: ReceiptTeams, input: T, before?: ReceiptRow): Promise<T> {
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
export const receiptChanges = (before: ReceiptRow, after: ReceiptRow) =>
  auditDiff({ ...toReceipt(before) }, { ...toReceipt(after) }, ['kind', 'status', 'shiftId', 'registerId', 'storeId', 'cashierId', 'partnerId', 'soldOn', 'soldAt', 'subtotal', 'discountTotal', 'taxTotal', 'total', 'ecrReceiptNo', 'ecrStatus', 'earchiveNo', 'originalId', 'giftCardId', 'approvedById', 'offline', 'offlineUuid', 'buyer', 'reviewNote', 'notes'])

export function receiptQueryHandlers(table: ScopedTable<ReceiptRow>, teams: ReceiptTeams) {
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
        { number: 'number', shiftId: 'shift_id', registerId: 'register_id', storeId: 'store_id' }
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
      if (!row || !(await visibleReceipt(ctx, teams))(row)) throw new NotFoundError('Fiş bulunamadı.')
      return toReceipt(row)
    },
  }
  return [list, page, get]
}

export function receiptCommandHandlers(table: ScopedTable<ReceiptRow>, refs: ReceiptRefs, teams: ReceiptTeams) {
  const create: CommandHandlerRegistration<ReceiptInput, ReceiptDto> = {
    command: CreateReceipt,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readReceiptInput(r), input)
      r.done()
      return value
    },
    async handle(given, ctx) {
      const input = await assignOwner(ctx, teams, given)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const now = ctx.now().toISOString()
      const row: ReceiptRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ReceiptSequence.code),
        ...columnsOf(input),
        kind: null,
        status: null,
        shift_id: null,
        register_id: null,
        partner_id: null,
        sold_on: null,
        sold_at: '',
        subtotal: null,
        discount_total: null,
        tax_total: null,
        total: null,
        ecr_receipt_no: '',
        ecr_status: '',
        earchive_no: '',
        original_id: '',
        gift_card_id: '',
        approved_by_id: '',
        offline: 0,
        offline_uuid: '',
        buyer: '',
        review_note: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toReceipt(row)
    },
  }

  const update: CommandHandlerRegistration<ReceiptInput & { id: string; version: number }, ReceiptDto> = {
    command: UpdateReceipt,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readReceiptInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(given, ctx) {
      const before = await table.lockForUpdate({ id: given.id })
      if (!before || !(await visibleReceipt(ctx, teams))(before)) throw new NotFoundError('Fiş bulunamadı.')
      const input = await assignOwner(ctx, teams, given, before)
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: ReceiptRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, receiptChanges(before, after))
      return toReceipt(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteReceipt,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleReceipt(ctx, teams))(row)) throw new NotFoundError('Fiş bulunamadı.')
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.', { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
