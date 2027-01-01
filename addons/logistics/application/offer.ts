/**
 * Nakliyeci teklifleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  openStates,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  CreateOffer,
  DeleteOffer,
  GetOffer,
  ListOffers,
  PageOffers,
  UpdateOffer,
  AcceptOffer,
  RejectOffer,
  OfferMachine,
  type OfferStatus,
  type OfferDto,
  type OfferInput,
} from '../contracts/index.ts'

import type { RecordRules } from './rules.ts'

export type OfferRow = {
  id: string
  company_id: string
  number: string
  order_id: string
  carrier_id: string
  amount: string
  plate: string
  available_on: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.offer.read' } as const
const CREATE = { permission: 'logistics.offer.create' } as const
const UPDATE = { permission: 'logistics.offer.update' } as const
const DELETE = { permission: 'logistics.offer.delete' } as const
const RESOURCE = 'logistics.offer'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const OfferSequence = translated({
  code: RESOURCE,
  pattern: 'NT-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Nakliyeci teklifi',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toOffer(r: OfferRow): OfferDto {
  return {
    id: r.id,
    number: r.number,
    orderId: r.order_id,
    carrierId: r.carrier_id,
    amount: r.amount,
    plate: r.plate,
    availableOn: r.available_on,
    notes: r.notes,
    status: r.status as OfferStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readOfferInput(r: InputReader): OfferInput {
  const orderId = r.text('orderId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const carrierId = r.text('carrierId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const amount = r.text('amount', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  const plate = r.text('plate', { max: 200 }) ?? ''
  const availableOn = r.text('availableOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    orderId: orderId as string,
    carrierId: carrierId as string,
    amount: amount as string,
    plate,
    ...(availableOn !== undefined ? { availableOn } : {}),
    notes,
  }
}

const columnsOf = (input: OfferInput) => ({
    order_id: input.orderId,
    carrier_id: input.carrierId,
    amount: input.amount,
    plate: input.plate ?? '',
    available_on: input.availableOn ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/offer-refs.ts). */
export interface OfferRefs {
  orderId(id: string): Promise<unknown>
  carrierId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: OfferRefs, input: OfferInput, before?: OfferRow) {
  const links = [
    { path: 'orderId', value: input.orderId, old: before?.order_id, find: refs.orderId },
    { path: 'carrierId', value: input.carrierId, old: before?.carrier_id, find: refs.carrierId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

const statusLabel = (id: string) => OfferMachine.states.find((st) => st.id === id)?.label ?? id

/** Kayıt yalnızca başlangıç durumundayken düzenlenir ve silinir. */
function assertEditable(row: OfferRow) {
  if (row.status !== OfferMachine.initial)
    throw new ValidationError(
      __('Yalnızca "{initial}" durumundaki kayıt değiştirilebilir (şu an: {status}).', { initial: statusLabel(OfferMachine.initial), status: statusLabel(row.status) }),
      []
    )
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  table: ScopedTable<OfferRow>,
  command: CommandHandlerRegistration<{ id: string; version: number }, OfferDto>['command'],
  id: (typeof OfferMachine.transitions)[number]['id'],
  rules: RecordRules<OfferInput, OfferRow>
): CommandHandlerRegistration<{ id: string; version: number }, OfferDto> {
  const step = OfferMachine.transitions.find((t) => t.id === id)!
  return {
    command: command,
    access: { permission: `logistics.offer.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Nakliyeci teklifi bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      const patch = { ...(await rules.step?.(id, before, ctx, {})), status: step.to, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: OfferRow = { ...before, ...patch, version }
      Object.assign(after, await rules.stepped?.(id, after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id)
      return toOffer(after)
    },
  }
}

export function offerQueryHandlers(table: ScopedTable<OfferRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, OfferDto[]> = {
    query: ListOffers,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toOffer)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<OfferDto>> = {
    query: PageOffers,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }], open: [{ status: { in: openStates(OfferMachine) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', orderId: 'order_id', carrierId: 'carrier_id', plate: 'plate' }
      )
      return { ...found, rows: found.rows.map(toOffer) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, OfferDto> = {
    query: GetOffer,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Nakliyeci teklifi bulunamadı.'))
      return toOffer(row)
    },
  }
  return [list, page, get]
}

export function offerCommandHandlers(table: ScopedTable<OfferRow>, refs: OfferRefs, rules: RecordRules<OfferInput, OfferRow> = {}) {
  const create: CommandHandlerRegistration<OfferInput, OfferDto> = {
    command: CreateOffer,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readOfferInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write?.(input, ctx)
      const now = ctx.now().toISOString()
      const row: OfferRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(OfferSequence.code),
        ...columnsOf(input),
        status: OfferMachine.initial,
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toOffer(row)
    },
  }

  const update: CommandHandlerRegistration<OfferInput & { id: string; version: number }, OfferDto> = {
    command: UpdateOffer,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readOfferInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Nakliyeci teklifi bulunamadı.'))
      assertEditable(before)
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write?.(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: OfferRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id)
      return toOffer(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteOffer,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Nakliyeci teklifi bulunamadı.'))
      assertEditable(row)
      await rules.remove?.(row, ctx)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(table, AcceptOffer, 'accept', rules), transition(table, RejectOffer, 'reject', rules)]
}
