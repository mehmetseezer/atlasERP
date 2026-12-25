/**
 * Hediye çekleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError } from '@atlas/kernel'
import {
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
  CreateGiftCard,
  DeleteGiftCard,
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
const CREATE = { permission: 'pos.gift-card.create' } as const
const UPDATE = { permission: 'pos.gift-card.update' } as const
const DELETE = { permission: 'pos.gift-card.delete' } as const
const RESOURCE = 'pos.gift-card'
const CODE = /^[A-Z0-9_-]+$/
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

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readGiftCardInput(r: InputReader): GiftCardInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: 'büyük harf, rakam, - ve _' })
  const validTo = r.text('validTo', { max: 10, pattern: DATE, patternMessage: 'YYYY-AA-GG biçiminde tarih' }) || undefined
  const active = r.bool('active') ?? true
  return {
    code,
    ...(validTo !== undefined ? { validTo } : {}),
    active,
  }
}

const columnsOf = (input: GiftCardInput) => ({
    code: input.code,
    valid_to: input.validTo ?? null,
    active: input.active ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<GiftCardRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError('Geçersiz girdi', [{ path: 'code', message: 'bu kod kullanılıyor' }])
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
        { code: 'code', receiptId: 'receipt_id' }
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
      if (!row) throw new NotFoundError('Hediye çeki bulunamadı.')
      return toGiftCard(row)
    },
  }
  return [list, page, get]
}

export function giftCardCommandHandlers(table: ScopedTable<GiftCardRow>) {
  const create: CommandHandlerRegistration<GiftCardInput, GiftCardDto> = {
    command: CreateGiftCard,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readGiftCardInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: GiftCardRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        amount: null,
        balance: null,
        issued_on: null,
        receipt_id: '',
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toGiftCard(row)
    },
  }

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
      if (!before) throw new NotFoundError('Hediye çeki bulunamadı.')
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toGiftCard({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteGiftCard,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError('Hediye çeki bulunamadı.')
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
