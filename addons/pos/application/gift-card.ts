/**
 * Hediye çekleri: liste, kayıt ve süre (üreten: atlas make:entity). Çek kasada satılır, bakiyesi kasada değişir (gift-cards.ts).
 */
import { NotFoundError, __ } from '@atlas/kernel'
import {
  auditDiff,
  ID,
  InputReader,
  pageInput,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type ScopedTable,
} from '@atlas/sdk'
import {
  GetGiftCard,
  ListGiftCards,
  PageGiftCards,
  UpdateGiftCard,
  type GiftCardDto,
  type GiftCardInput,
} from '../contracts/index.ts'

export type GiftCardRow = {
  id: string
  company_id: string
  code: string
  amount: string | null
  balance: string | null
  issued_on: string | null
  valid_to: string | null
  receipt_id: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'pos.gift-card.read' } as const
const UPDATE = { permission: 'pos.gift-card.update' } as const
const RESOURCE = 'pos.gift-card'
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toGiftCard(r: GiftCardRow): GiftCardDto {
  return {
    id: r.id,
    code: r.code,
    amount: r.amount,
    balance: r.balance,
    issuedOn: r.issued_on,
    validTo: r.valid_to,
    receiptId: r.receipt_id,
    active: r.active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Boş tarih süresizdir. */
function readGiftCardInput(r: InputReader): GiftCardInput {
  const validTo = r.text('validTo', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  return { ...(validTo ? { validTo } : {}), active: r.bool('active') ?? true }
}

export function giftCardQueryHandlers(table: ScopedTable<GiftCardRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, GiftCardDto[]> = {
    query: ListGiftCards,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toGiftCard)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<GiftCardDto>> = {
    query: PageGiftCards,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code' }
      )
      return { ...found, rows: found.rows.map(toGiftCard) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, GiftCardDto> = {
    query: GetGiftCard,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Hediye çeki bulunamadı.'))
      return toGiftCard(row)
    },
  }
  return [list, page, get]
}

export function giftCardCommandHandlers(table: ScopedTable<GiftCardRow>) {
  const update: CommandHandlerRegistration<GiftCardInput & { id: string; version: number }, GiftCardDto> = {
    command: UpdateGiftCard,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readGiftCardInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Hediye çeki bulunamadı.'))
      const patch = { valid_to: input.validTo ?? null, active: input.active ? 1 : 0, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id, auditDiff({ validTo: before.valid_to, active: before.active }, { validTo: patch.valid_to, active: patch.active }, ['validTo', 'active']))
      return toGiftCard({ ...before, ...patch, version })
    },
  }

  return [update]
}
