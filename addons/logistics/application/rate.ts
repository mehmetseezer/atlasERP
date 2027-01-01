/**
 * Hat fiyatları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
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
  CreateRate,
  DeleteRate,
  GetRate,
  ListRates,
  PageRates,
  UpdateRate,
  type RateBody,
  type RateBasis,
  type RateDto,
  type RateInput,
} from '../contracts/index.ts'

export type RateRow = {
  id: string
  company_id: string
  customer_id: string
  load_place: string
  unload_place: string
  body: string | null
  basis: string
  price: string
  valid_from: string
  valid_to: string | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'logistics.rate.read' } as const
const CREATE = { permission: 'logistics.rate.create' } as const
const UPDATE = { permission: 'logistics.rate.update' } as const
const DELETE = { permission: 'logistics.rate.delete' } as const
const RESOURCE = 'logistics.rate'
const DECIMAL = /^\d{1,13}([.,]\d{1,2})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toRate(r: RateRow): RateDto {
  return {
    id: r.id,
    customerId: r.customer_id,
    loadPlace: r.load_place,
    unloadPlace: r.unload_place,
    body: r.body as RateBody | null,
    basis: r.basis as RateBasis,
    price: r.price,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readRateInput(r: InputReader): RateInput {
  const customerId = r.text('customerId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const loadPlace = r.text('loadPlace', { required: true, max: 200 }) ?? ''
  const unloadPlace = r.text('unloadPlace', { required: true, max: 200 }) ?? ''
  const body = r.text('body', { pattern: /^(van|pickup|truck|long_truck|semi|lowbed|other)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const basis = r.text('basis', { required: true, pattern: /^(trip|ton|pallet)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const price = r.text('price', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 2 ondalıklı sayı') })?.replace(',', '.') || undefined
  if (price && Number(price) === 0) r.issues.push({ path: 'price', message: __('sıfırdan büyük olmalı') })
  const validFrom = r.text('validFrom', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const validTo = r.text('validTo', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  if (validFrom && validTo && validTo < validFrom) r.issues.push({ path: 'validTo', message: __('başlangıçtan önce olamaz') })
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    customerId: customerId as string,
    loadPlace,
    unloadPlace,
    ...(body !== undefined ? { body: body as RateBody } : {}),
    basis: basis as RateBasis,
    price: price as string,
    validFrom: validFrom as string,
    ...(validTo !== undefined ? { validTo } : {}),
    notes,
  }
}

const columnsOf = (input: RateInput) => ({
    customer_id: input.customerId,
    load_place: input.loadPlace,
    unload_place: input.unloadPlace,
    body: input.body ?? null,
    basis: input.basis,
    price: input.price,
    valid_from: input.validFrom,
    valid_to: input.validTo ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/rate-refs.ts). */
export interface RateRefs {
  customerId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: RateRefs, input: RateInput, before?: RateRow) {
  const links = [
    { path: 'customerId', value: input.customerId, old: before?.customer_id, find: refs.customerId },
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

export function rateQueryHandlers(table: ScopedTable<RateRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, RateDto[]> = {
    query: ListRates,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['load_place', 'asc']] })).map(toRate)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<RateDto>> = {
    query: PageRates,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['load_place', 'asc']] },
        grid,
        { customerId: 'customer_id', loadPlace: 'load_place', unloadPlace: 'unload_place' }
      )
      return { ...found, rows: found.rows.map(toRate) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, RateDto> = {
    query: GetRate,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Hat fiyatı bulunamadı.'))
      return toRate(row)
    },
  }
  return [list, page, get]
}

export function rateCommandHandlers(table: ScopedTable<RateRow>, refs: RateRefs) {
  const create: CommandHandlerRegistration<RateInput, RateDto> = {
    command: CreateRate,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readRateInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const now = ctx.now().toISOString()
      const row: RateRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toRate(row)
    },
  }

  const update: CommandHandlerRegistration<RateInput & { id: string; version: number }, RateDto> = {
    command: UpdateRate,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readRateInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Hat fiyatı bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toRate({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteRate,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Hat fiyatı bulunamadı.'))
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

  return [create, update, remove]
}
