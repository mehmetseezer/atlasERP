/**
 * SGK teşvikleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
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
  CreateIncentive,
  DeleteIncentive,
  GetIncentive,
  ListIncentives,
  PageIncentives,
  UpdateIncentive,
  type IncentiveMethod,
  type IncentiveBase,
  type IncentiveDto,
  type IncentiveInput,
} from '../contracts/index.ts'

export type IncentiveRow = {
  id: string
  company_id: string
  code: string
  name: string
  law_no: string
  document_type: string
  method: string
  rate: string
  base: string
  valid_from: string
  valid_to: string | null
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.incentive.read' } as const
const CREATE = { permission: 'payroll.incentive.create' } as const
const UPDATE = { permission: 'payroll.incentive.update' } as const
const DELETE = { permission: 'payroll.incentive.delete' } as const
const RESOURCE = 'payroll.incentive'
const CODE = /^[A-Z0-9_-]+$/
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toIncentive(r: IncentiveRow): IncentiveDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    lawNo: r.law_no,
    documentType: r.document_type,
    method: r.method as IncentiveMethod,
    rate: r.rate,
    base: r.base as IncentiveBase,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readIncentiveInput(r: InputReader): IncentiveInput {
  const code = (r.text('code', { required: true, max: 30 }) ?? '').toUpperCase()
  if (code && !CODE.test(code)) r.issues.push({ path: 'code', message: __('büyük harf, rakam, - ve _') })
  const name = r.text('name', { required: true, max: 200 }) ?? ''
  const lawNo = r.text('lawNo', { max: 200 }) ?? ''
  const documentType = r.text('documentType', { max: 200 }) ?? ''
  const method = r.text('method', { required: true, pattern: /^(points|share)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const rate = r.text('rate', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('rate', rate, { min: '0', max: '100' })
  const base = r.text('base', { required: true, pattern: /^(actual|minimum)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const validFrom = r.text('validFrom', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const validTo = r.text('validTo', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const isActive = r.bool('isActive') ?? true
  return {
    code,
    name,
    lawNo,
    documentType,
    method: method as IncentiveMethod,
    rate: rate as string,
    base: base as IncentiveBase,
    validFrom: validFrom as string,
    ...(validTo !== undefined ? { validTo } : {}),
    isActive,
  }
}

const columnsOf = (input: IncentiveInput) => ({
    code: input.code,
    name: input.name,
    law_no: input.lawNo ?? '',
    document_type: input.documentType ?? '',
    method: input.method,
    rate: input.rate,
    base: input.base,
    valid_from: input.validFrom,
    valid_to: input.validTo ?? null,
    is_active: input.isActive ? 1 : 0,
})

/** Kod şirket içinde benzersizdir. */
async function assertUnique(table: ScopedTable<IncentiveRow>, value: string, selfId?: string) {
  const clash = await table.findOne({ code: value })
  if (clash && clash.id !== selfId)
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'code', message: __('bu kod kullanılıyor') }])
}

/** Geçmişte görünen alan farkı */
export const incentiveChanges = (before: IncentiveRow, after: IncentiveRow) =>
  auditDiff({ ...toIncentive(before) }, { ...toIncentive(after) }, ['code', 'name', 'lawNo', 'documentType', 'method', 'rate', 'base', 'validFrom', 'validTo', 'isActive'])

export function incentiveQueryHandlers(table: ScopedTable<IncentiveRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, IncentiveDto[]> = {
    query: ListIncentives,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['code', 'asc']] })).map(toIncentive)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<IncentiveDto>> = {
    query: PageIncentives,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['code', 'asc']] },
        grid,
        { code: 'code', name: 'name', lawNo: 'law_no', documentType: 'document_type' }
      )
      return { ...found, rows: found.rows.map(toIncentive) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, IncentiveDto> = {
    query: GetIncentive,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('SGK teşviki bulunamadı.'))
      return toIncentive(row)
    },
  }
  return [list, page, get]
}

export function incentiveCommandHandlers(table: ScopedTable<IncentiveRow>) {
  const create: CommandHandlerRegistration<IncentiveInput, IncentiveDto> = {
    command: CreateIncentive,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readIncentiveInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertUnique(table, input.code)
      const now = ctx.now().toISOString()
      const row: IncentiveRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toIncentive(row)
    },
  }

  const update: CommandHandlerRegistration<IncentiveInput & { id: string; version: number }, IncentiveDto> = {
    command: UpdateIncentive,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readIncentiveInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('SGK teşviki bulunamadı.'))
      await assertUnique(table, input.code, before.id)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: IncentiveRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, incentiveChanges(before, after))
      return toIncentive(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteIncentive,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('SGK teşviki bulunamadı.'))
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
