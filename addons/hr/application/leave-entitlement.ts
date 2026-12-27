/**
 * İzin hak edişleri: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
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
  CreateLeaveEntitlement,
  DeleteLeaveEntitlement,
  GetLeaveEntitlement,
  ListLeaveEntitlements,
  UpdateLeaveEntitlement,
  PageLeaveEntitlements,
  type LeaveEntitlementSource,
  type LeaveEntitlementDto,
  type LeaveEntitlementInput,
} from '../contracts/index.ts'

export type LeaveEntitlementRow = {
  id: string
  company_id: string
  employee_id: string
  type_id: string
  granted_on: string
  days: string
  source: string | null
  seniority_year: number | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'hr.leave-entitlement.read' } as const
const CREATE = { permission: 'hr.leave-entitlement.create' } as const
const UPDATE = { permission: 'hr.leave-entitlement.update' } as const
const DELETE = { permission: 'hr.leave-entitlement.delete' } as const
const RESOURCE = 'hr.leave-entitlement'
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toLeaveEntitlement(r: LeaveEntitlementRow): LeaveEntitlementDto {
  return {
    id: r.id,
    employeeId: r.employee_id,
    typeId: r.type_id,
    grantedOn: r.granted_on,
    days: r.days,
    source: r.source as LeaveEntitlementSource | null,
    seniorityYear: r.seniority_year,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readLeaveEntitlementInput(r: InputReader): LeaveEntitlementInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const typeId = r.text('typeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const grantedOn = r.text('grantedOn', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const days = r.text('days', { required: true, max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  const source = r.text('source', { pattern: /^(seniority|manual|carryover|payout)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    employeeId: employeeId as string,
    typeId: typeId as string,
    grantedOn: grantedOn as string,
    days: days as string,
    ...(source !== undefined ? { source: source as LeaveEntitlementSource } : {}),
    notes,
  }
}

const columnsOf = (input: LeaveEntitlementInput) => ({
    employee_id: input.employeeId,
    type_id: input.typeId,
    granted_on: input.grantedOn,
    days: input.days,
    source: input.source ?? 'manual',
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/leave-entitlement-refs.ts). */
export interface LeaveEntitlementRefs {
  employeeId(id: string): Promise<unknown>
  typeId(id: string): Promise<unknown>
  /** Tür yıllık izin bakiyesinden düşüyor mu? Hak ediş yalnızca bu türlere yazılır. */
  isAnnual(typeId: string): Promise<boolean>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: LeaveEntitlementRefs, input: LeaveEntitlementInput, before?: LeaveEntitlementRow) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
    { path: 'typeId', value: input.typeId, old: before?.type_id, find: refs.typeId },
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

/** Elle yalnızca düzeltme ve devir yazılır; kıdem ve çıkış satırlarını sistem oluşturur. */
async function assertManual(refs: LeaveEntitlementRefs, input: LeaveEntitlementInput, before?: LeaveEntitlementRow) {
  if (before && (before.source === 'seniority' || before.source === 'payout'))
    throw new ValidationError(__('Sistemin oluşturduğu hak ediş değiştirilemez; düzeltme için ayrı bir satır ekleyin (eksi gün verilebilir).'), [])
  if (input.source === 'seniority' || input.source === 'payout') throw new ValidationError(__('Geçersiz girdi'), [{ path: 'source', message: __('bu kaynağı yalnızca sistem yazar') }])
  if (!(await refs.isAnnual(input.typeId))) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'typeId', message: __('yıllık izin bakiyesinden düşen bir tür seçin') }])
}

export function leaveEntitlementQueryHandlers(table: ScopedTable<LeaveEntitlementRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, LeaveEntitlementDto[]> = {
    query: ListLeaveEntitlements,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['granted_on', 'desc']] })).map(toLeaveEntitlement)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<LeaveEntitlementDto>> = {
    query: PageLeaveEntitlements,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['granted_on', 'desc']] },
        grid,
        { employeeId: 'employee_id', typeId: 'type_id' }
      )
      return { ...found, rows: found.rows.map(toLeaveEntitlement) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, LeaveEntitlementDto> = {
    query: GetLeaveEntitlement,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('İzin hak edişi bulunamadı.'))
      return toLeaveEntitlement(row)
    },
  }
  return [list, page, get]
}

export function leaveEntitlementCommandHandlers(table: ScopedTable<LeaveEntitlementRow>, refs: LeaveEntitlementRefs) {
  const create: CommandHandlerRegistration<LeaveEntitlementInput, LeaveEntitlementDto> = {
    command: CreateLeaveEntitlement,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readLeaveEntitlementInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      await assertManual(refs, input)
      const now = ctx.now().toISOString()
      const row: LeaveEntitlementRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        seniority_year: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toLeaveEntitlement(row)
    },
  }

  const update: CommandHandlerRegistration<LeaveEntitlementInput & { id: string; version: number }, LeaveEntitlementDto> = {
    command: UpdateLeaveEntitlement,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readLeaveEntitlementInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('İzin hak edişi bulunamadı.'))
      await assertRefs(refs, input, before)
      await assertManual(refs, input, before)
      const patch = { ...columnsOf(input), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      ctx.audit.resource(RESOURCE, before.id)
      return toLeaveEntitlement({ ...before, ...patch, version })
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteLeaveEntitlement,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('İzin hak edişi bulunamadı.'))
      if (row.source === 'payout') throw new ValidationError(__('İşten çıkışta kapanan bakiye silinemez.'), [])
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
