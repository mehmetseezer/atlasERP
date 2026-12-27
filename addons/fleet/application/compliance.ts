/**
 * Yasal takip: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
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
  CreateCompliance,
  DeleteCompliance,
  GetCompliance,
  ListCompliances,
  PageCompliances,
  UpdateCompliance,
  type ComplianceType,
  type ComplianceDto,
  type ComplianceInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type ComplianceRow = {
  id: string
  company_id: string
  number: string
  vehicle_id: string
  driver_user_id: string | null
  type: string
  valid_from: string
  valid_to: string | null
  policy_no: string
  insurer: string
  amount: string | null
  paid_on: string | null
  reminded_days: number | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'fleet.compliance.read' } as const
const CREATE = { permission: 'fleet.compliance.create' } as const
const UPDATE = { permission: 'fleet.compliance.update' } as const
const DELETE = { permission: 'fleet.compliance.delete' } as const
const RESOURCE = 'fleet.compliance'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ComplianceSequence = translated({
  code: RESOURCE,
  pattern: 'YT-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Yasal takip',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toCompliance(r: ComplianceRow): ComplianceDto {
  return {
    id: r.id,
    number: r.number,
    vehicleId: r.vehicle_id,
    driverUserId: r.driver_user_id,
    type: r.type as ComplianceType,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    policyNo: r.policy_no,
    insurer: r.insurer,
    amount: r.amount,
    paidOn: r.paid_on,
    remindedDays: r.reminded_days,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readComplianceInput(r: InputReader): ComplianceInput {
  const vehicleId = r.text('vehicleId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const type = r.text('type', { required: true, pattern: /^(inspection|traffic_insurance|casco|mtv|emission)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const validFrom = r.text('validFrom', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const validTo = r.text('validTo', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const policyNo = r.text('policyNo', { max: 200 }) ?? ''
  const insurer = r.text('insurer', { max: 200 }) ?? ''
  const amount = r.text('amount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  const paidOn = r.text('paidOn', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const notes = r.text('notes', { max: 2000 }) ?? ''
  // Koşulu sağlanmayan alan formda görünmez ve boş kaydedilir.
  const shown = {
    policyNo: ['traffic_insurance', 'casco'].includes(type ?? ''),
    insurer: ['traffic_insurance', 'casco'].includes(type ?? ''),
    paidOn: ['mtv'].includes(type ?? ''),
  }
  return {
    vehicleId: vehicleId as string,
    type: type as ComplianceType,
    validFrom: validFrom as string,
    ...(validTo !== undefined ? { validTo } : {}),
    policyNo: shown.policyNo ? policyNo : '',
    insurer: shown.insurer ? insurer : '',
    ...(amount !== undefined ? { amount } : {}),
    ...(shown.paidOn && paidOn !== undefined ? { paidOn } : {}),
    notes,
  }
}

const columnsOf = (input: ComplianceInput) => ({
    vehicle_id: input.vehicleId,
    type: input.type,
    valid_from: input.validFrom,
    valid_to: input.validTo ?? null,
    policy_no: input.policyNo ?? '',
    insurer: input.insurer ?? '',
    amount: input.amount ?? null,
    paid_on: input.paidOn ?? null,
    notes: input.notes ?? '',
})

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/compliance-refs.ts). */
export interface ComplianceRefs {
  vehicleId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ComplianceRefs, input: ComplianceInput, before?: ComplianceRow) {
  const links = [
    { path: 'vehicleId', value: input.vehicleId, old: before?.vehicle_id, find: refs.vehicleId },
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

const READ_ALL = 'fleet.compliance.read-all'

/**
 * Kayıt kuralı "kendi kayıtları": fleet.compliance.read-all izni olmayan kullanıcı yalnızca kendisinin kayıtları
 * görür; başkasının kaydı yokmuş gibi davranılır (404).
 */
async function complianceScope(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<Array<TableFilter<ComplianceRow>>> {
  if (ctx.principal?.kind === 'system' || (await ctx.can(READ_ALL))) return [{}]
  const me = ctx.principal?.userId
  return [...(me ? [{ driver_user_id: me }] : [])]
}
/** Aynı kural, okunmuş kayıtta */
export async function visibleCompliance(ctx: Pick<HandlerContext, 'principal' | 'can'>): Promise<(row: Pick<ComplianceRow, 'driver_user_id'>) => boolean> {
  const scope = await complianceScope(ctx)
  return (row) => matchesAny<ComplianceRow>(scope, row)
}

/** Geçmişte görünen alan farkı */
export const complianceChanges = (before: ComplianceRow, after: ComplianceRow) =>
  auditDiff({ ...toCompliance(before) }, { ...toCompliance(after) }, ['vehicleId', 'driverUserId', 'type', 'validFrom', 'validTo', 'policyNo', 'insurer', 'amount', 'paidOn', 'remindedDays', 'notes'])

export function complianceQueryHandlers(table: ScopedTable<ComplianceRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ComplianceDto[]> = {
    query: ListCompliances,
    access: READ,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['valid_from', 'desc'], ['created_at', 'desc']] })).filter(await visibleCompliance(ctx)).map(toCompliance)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ComplianceDto>> = {
    query: PageCompliances,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { anyOf: [await complianceScope(ctx)], views: { mine: [{ driver_user_id: ctx.principal?.userId ?? '' }] }, orderBy: [['valid_from', 'desc'], ['created_at', 'desc']] },
        grid,
        { number: 'number', vehicleId: 'vehicle_id', driverUserId: 'driver_user_id' }
      )
      return { ...found, rows: found.rows.map(toCompliance) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ComplianceDto> = {
    query: GetCompliance,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.findOne({ id: input.id })
      if (!row || !(await visibleCompliance(ctx))(row)) throw new NotFoundError(__('Yasal takip bulunamadı.'))
      return toCompliance(row)
    },
  }
  return [list, page, get]
}

export function complianceCommandHandlers(table: ScopedTable<ComplianceRow>, refs: ComplianceRefs, rules: RecordRules<ComplianceInput, ComplianceRow>) {
  const create: CommandHandlerRegistration<ComplianceInput, ComplianceDto> = {
    command: CreateCompliance,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readComplianceInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: ComplianceRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ComplianceSequence.code),
        ...columnsOf(input),
        driver_user_id: null,
        reminded_days: null,
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      Object.assign(row, await rules.saved?.(row, ctx))
      ctx.audit.resource(RESOURCE, row.id)
      return toCompliance(row)
    },
  }

  const update: CommandHandlerRegistration<ComplianceInput & { id: string; version: number }, ComplianceDto> = {
    command: UpdateCompliance,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readComplianceInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleCompliance(ctx))(before)) throw new NotFoundError(__('Yasal takip bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ComplianceRow = { ...before, ...patch, version }
      Object.assign(after, await rules.saved?.(after, ctx, before))
      ctx.audit.resource(RESOURCE, after.id, complianceChanges(before, after))
      return toCompliance(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteCompliance,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row || !(await visibleCompliance(ctx))(row)) throw new NotFoundError(__('Yasal takip bulunamadı.'))
      await rules.remove?.(row, ctx)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await rules.removed?.(row, ctx)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
