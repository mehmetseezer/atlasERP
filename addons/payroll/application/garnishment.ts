/**
 * İcralar: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateGarnishment,
  DeleteGarnishment,
  GetGarnishment,
  ListGarnishments,
  PageGarnishments,
  UpdateGarnishment,
  type GarnishmentKind,
  type GarnishmentDto,
  type GarnishmentInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type GarnishmentRow = {
  id: string
  company_id: string
  employee_id: string
  kind: string
  file_no: string
  office: string
  received_on: string
  total: string | null
  monthly_amount: string | null
  rate: string | null
  remaining: string | null
  priority: number
  is_active: number
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.garnishment.read' } as const
const CREATE = { permission: 'payroll.garnishment.create' } as const
const UPDATE = { permission: 'payroll.garnishment.update' } as const
const DELETE = { permission: 'payroll.garnishment.delete' } as const
const RESOURCE = 'payroll.garnishment'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toGarnishment(r: GarnishmentRow): GarnishmentDto {
  return {
    id: r.id,
    employeeId: r.employee_id,
    kind: r.kind as GarnishmentKind,
    fileNo: r.file_no,
    office: r.office,
    receivedOn: r.received_on,
    total: r.total,
    monthlyAmount: r.monthly_amount,
    rate: r.rate,
    remaining: r.remaining,
    priority: r.priority,
    isActive: r.is_active === 1,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readGarnishmentInput(r: InputReader): GarnishmentInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const kind = r.text('kind', { required: true, pattern: /^(execution|alimony)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const fileNo = r.text('fileNo', { required: true, max: 200 }) ?? ''
  const office = r.text('office', { required: true, max: 200 }) ?? ''
  const receivedOn = r.text('receivedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const total = r.text('total', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('total', total, { min: '0.01' })
  const monthlyAmount = r.text('monthlyAmount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('monthlyAmount', monthlyAmount, { min: '0.01' })
  const rate = r.text('rate', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('rate', rate, { min: '0', max: '100' })
  const priority = r.int('priority', { required: true, min: 1 })
  const isActive = r.bool('isActive') ?? true
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    total: ['execution'].includes(kind ?? ''),
    monthlyAmount: ['alimony'].includes(kind ?? ''),
    rate: ['execution'].includes(kind ?? ''),
  }
  if (shown.total && !total) r.issues.push({ path: 'total', message: __('zorunlu') })
  if (shown.monthlyAmount && !monthlyAmount) r.issues.push({ path: 'monthlyAmount', message: __('zorunlu') })
  return {
    employeeId: employeeId as string,
    kind: kind as GarnishmentKind,
    fileNo,
    office,
    receivedOn: receivedOn as string,
    ...(shown.total && total !== undefined ? { total } : {}),
    ...(shown.monthlyAmount && monthlyAmount !== undefined ? { monthlyAmount } : {}),
    ...(shown.rate && rate !== undefined ? { rate } : {}),
    priority: priority as number,
    isActive,
  }
}

const columnsOf = (input: GarnishmentInput) => ({
    employee_id: input.employeeId,
    kind: input.kind,
    file_no: input.fileNo,
    office: input.office,
    received_on: input.receivedOn,
    total: input.total ?? null,
    monthly_amount: input.monthlyAmount ?? null,
    rate: input.rate ?? null,
    priority: input.priority,
    is_active: input.isActive ? 1 : 0,
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/garnishment-refs.ts). */
export interface GarnishmentRefs {
  employeeId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: GarnishmentRefs, input: GarnishmentInput, before?: GarnishmentRow) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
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

/** Geçmişte görünen alan farkı */
export const garnishmentChanges = (before: GarnishmentRow, after: GarnishmentRow) =>
  auditDiff({ ...toGarnishment(before) }, { ...toGarnishment(after) }, ['employeeId', 'kind', 'fileNo', 'office', 'receivedOn', 'total', 'monthlyAmount', 'rate', 'remaining', 'priority', 'isActive'])

export function garnishmentQueryHandlers(table: ScopedTable<GarnishmentRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, GarnishmentDto[]> = {
    query: ListGarnishments,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['file_no', 'asc']] })).map(toGarnishment)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<GarnishmentDto>> = {
    query: PageGarnishments,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['file_no', 'asc']] },
        grid,
        { employeeId: 'employee_id', fileNo: 'file_no', office: 'office' }
      )
      return { ...found, rows: found.rows.map(toGarnishment) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, GarnishmentDto> = {
    query: GetGarnishment,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('İcra bulunamadı.'))
      return toGarnishment(row)
    },
  }
  return [list, page, get]
}

export function garnishmentCommandHandlers(table: ScopedTable<GarnishmentRow>, refs: GarnishmentRefs, rules: RecordRules<GarnishmentInput, GarnishmentRow>) {
  const create: CommandHandlerRegistration<GarnishmentInput, GarnishmentDto> = {
    command: CreateGarnishment,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readGarnishmentInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: GarnishmentRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        remaining: null,
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toGarnishment(row)
    },
  }

  const update: CommandHandlerRegistration<GarnishmentInput & { id: string; version: number }, GarnishmentDto> = {
    command: UpdateGarnishment,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readGarnishmentInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İcra bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: GarnishmentRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, garnishmentChanges(before, after))
      return toGarnishment(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteGarnishment,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('İcra bulunamadı.'))
      await rules.remove?.(row)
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
