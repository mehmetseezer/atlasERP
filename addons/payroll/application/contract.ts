/**
 * Ücret tanımları: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __, translated } from '@atlas/kernel'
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
  CreateContract,
  DeleteContract,
  GetContract,
  ListContracts,
  PageContracts,
  UpdateContract,
  type ContractWageType,
  type ContractWagePeriod,
  type ContractSgkStatus,
  type ContractDisabilityDegree,
  type ContractDto,
  type ContractInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type ContractRow = {
  id: string
  company_id: string
  number: string
  employee_id: string
  valid_from: string
  is_minimum_wage: number
  wage_type: string
  wage_period: string
  amount: string | null
  sgk_status: string
  incentive_id: string | null
  disability_degree: string | null
  bes_rate: string | null
  opening_tax_base: string | null
  notes: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.contract.read' } as const
const CREATE = { permission: 'payroll.contract.create' } as const
const UPDATE = { permission: 'payroll.contract.update' } as const
const DELETE = { permission: 'payroll.contract.delete' } as const
const RESOURCE = 'payroll.contract'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const ContractSequence = translated({
  code: RESOURCE,
  pattern: 'UT-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Ücret tanımı',
} as const)
const DECIMAL = /^-?\d{1,13}([.,]\d{1,4})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toContract(r: ContractRow): ContractDto {
  return {
    id: r.id,
    number: r.number,
    employeeId: r.employee_id,
    validFrom: r.valid_from,
    isMinimumWage: r.is_minimum_wage === 1,
    wageType: r.wage_type as ContractWageType,
    wagePeriod: r.wage_period as ContractWagePeriod,
    amount: r.amount,
    sgkStatus: r.sgk_status as ContractSgkStatus,
    incentiveId: r.incentive_id,
    disabilityDegree: r.disability_degree as ContractDisabilityDegree | null,
    besRate: r.bes_rate,
    openingTaxBase: r.opening_tax_base,
    notes: r.notes,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readContractInput(r: InputReader): ContractInput {
  const employeeId = r.text('employeeId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const validFrom = r.text('validFrom', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const isMinimumWage = r.bool('isMinimumWage') ?? false
  const wageType = r.text('wageType', { required: true, pattern: /^(gross|net)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const wagePeriod = r.text('wagePeriod', { required: true, pattern: /^(monthly|daily|hourly)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const amount = r.text('amount', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('amount', amount, { min: '0' })
  const sgkStatus = r.text('sgkStatus', { required: true, pattern: /^(normal|retired|trainee)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const incentiveId = r.text('incentiveId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const disabilityDegree = r.text('disabilityDegree', { pattern: /^(1|2|3)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const besRate = r.text('besRate', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('besRate', besRate, { min: '0', max: '100' })
  const openingTaxBase = r.text('openingTaxBase', { max: 20, pattern: DECIMAL, patternMessage: __('en çok 4 ondalıklı sayı') })?.replace(',', '.') || undefined
  r.range('openingTaxBase', openingTaxBase, { min: '0' })
  const notes = r.text('notes', { max: 2000 }) ?? ''
  return {
    employeeId: employeeId as string,
    validFrom: validFrom as string,
    isMinimumWage,
    wageType: wageType as ContractWageType,
    wagePeriod: wagePeriod as ContractWagePeriod,
    ...(amount !== undefined ? { amount } : {}),
    sgkStatus: sgkStatus as ContractSgkStatus,
    ...(incentiveId !== undefined ? { incentiveId } : {}),
    ...(disabilityDegree !== undefined ? { disabilityDegree: disabilityDegree as ContractDisabilityDegree } : {}),
    ...(besRate !== undefined ? { besRate } : {}),
    ...(openingTaxBase !== undefined ? { openingTaxBase } : {}),
    notes,
  }
}

const columnsOf = (input: ContractInput) => ({
    employee_id: input.employeeId,
    valid_from: input.validFrom,
    is_minimum_wage: input.isMinimumWage ? 1 : 0,
    wage_type: input.wageType,
    wage_period: input.wagePeriod,
    amount: input.amount ?? null,
    sgk_status: input.sgkStatus,
    incentive_id: input.incentiveId ?? null,
    disability_degree: input.disabilityDegree ?? null,
    bes_rate: input.besRate ?? null,
    opening_tax_base: input.openingTaxBase ?? null,
    notes: input.notes ?? '',
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends ContractInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/contract-refs.ts). */
export interface ContractRefs {
  employeeId(id: string): Promise<unknown>
  incentiveId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. */
async function assertRefs(refs: ContractRefs, input: ContractInput, before?: ContractRow) {
  const links = [
    { path: 'employeeId', value: input.employeeId, old: before?.employee_id, find: refs.employeeId },
    { path: 'incentiveId', value: input.incentiveId, old: before?.incentive_id, find: refs.incentiveId },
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
export const contractChanges = (before: ContractRow, after: ContractRow) =>
  auditDiff({ ...toContract(before) }, { ...toContract(after) }, ['employeeId', 'validFrom', 'isMinimumWage', 'wageType', 'wagePeriod', 'amount', 'sgkStatus', 'incentiveId', 'disabilityDegree', 'besRate', 'openingTaxBase', 'notes'])

export function contractQueryHandlers(table: ScopedTable<ContractRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ContractDto[]> = {
    query: ListContracts,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toContract)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ContractDto>> = {
    query: PageContracts,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['created_at', 'desc']] },
        grid,
        { number: 'number', employeeId: 'employee_id' }
      )
      return { ...found, rows: found.rows.map(toContract) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ContractDto> = {
    query: GetContract,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Ücret tanımı bulunamadı.'))
      return toContract(row)
    },
  }
  return [list, page, get]
}

export function contractCommandHandlers(table: ScopedTable<ContractRow>, refs: ContractRefs, rules: RecordRules<ContractInput, ContractRow>) {
  const create: CommandHandlerRegistration<ContractInput, ContractDto> = {
    command: CreateContract,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readContractInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertRefs(refs, input)
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: ContractRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(ContractSequence.code),
        ...columnsOf(input),
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      ctx.audit.resource(RESOURCE, row.id)
      return toContract(row)
    },
  }

  const update: CommandHandlerRegistration<ContractInput & { id: string; version: number }, ContractDto> = {
    command: UpdateContract,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readContractInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Ücret tanımı bulunamadı.'))
      await assertRefs(refs, input, before)
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      const after: ContractRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, contractChanges(before, after))
      return toContract(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteContract,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Ücret tanımı bulunamadı.'))
      await rules.remove?.(row)
      try {
        await table.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove]
}
