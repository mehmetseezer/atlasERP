/**
 * Yasal parametreler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, __ } from '@atlas/kernel'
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
  CreateParameter,
  DeleteParameter,
  GetParameter,
  ListParameters,
  PageParameters,
  UpdateParameter,
  type ParameterName,
  type ParameterDto,
  type ParameterInput,
} from '../contracts/index.ts'
import type { RecordRules } from './rules.ts'

export type ParameterRow = {
  id: string
  company_id: string
  name: string
  valid_from: string
  valid_to: string | null
  value: string
  source: string
  version: number
  created_at: string
  updated_at: string
}

const READ = { permission: 'payroll.parameter.read' } as const
const CREATE = { permission: 'payroll.parameter.create' } as const
const UPDATE = { permission: 'payroll.parameter.update' } as const
const DELETE = { permission: 'payroll.parameter.delete' } as const
const RESOURCE = 'payroll.parameter'
const DATE = /^\d{4}-\d{2}-\d{2}$/

export function toParameter(r: ParameterRow): ParameterDto {
  return {
    id: r.id,
    name: r.name as ParameterName,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    value: r.value,
    source: r.source,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readParameterInput(r: InputReader): ParameterInput {
  const name = r.text('name', { required: true, pattern: /^(asgari_ucret_brut|sgk_tavan_katsayi|sgk_isci_orani|sgk_isveren_orani|issizlik_isci|issizlik_isveren|sgdp_isci_orani|sgdp_isveren_orani|cirak_matrah_orani|cirak_isveren_orani|gv_dilimleri|damga_orani|engellilik_1|engellilik_2|engellilik_3|yemek_istisna_sgk|yemek_istisna_gv|sigorta_indirim_orani|fazla_mesai_orani|fazla_sure_orani|icra_azami_oran|kidem_tavani|ihbar_sureleri)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const validFrom = r.text('validFrom', { required: true, max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const validTo = r.text('validTo', { max: 10, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) || undefined
  const value = r.text('value', { required: true, max: 200 }) ?? ''
  const source = r.text('source', { max: 200 }) ?? ''
  return {
    name: name as ParameterName,
    validFrom: validFrom as string,
    ...(validTo !== undefined ? { validTo } : {}),
    value,
    source,
  }
}

const columnsOf = (input: ParameterInput) => ({
    name: input.name,
    valid_from: input.validFrom,
    valid_to: input.validTo ?? null,
    value: input.value,
    source: input.source ?? '',
})

/** Geçmişte görünen alan farkı */
export const parameterChanges = (before: ParameterRow, after: ParameterRow) =>
  auditDiff({ ...toParameter(before) }, { ...toParameter(after) }, ['name', 'validFrom', 'validTo', 'value', 'source'])

export function parameterQueryHandlers(table: ScopedTable<ParameterRow>) {
  const list: QueryHandlerRegistration<Record<string, never>, ParameterDto[]> = {
    query: ListParameters,
    access: READ,
    async handle() {
      return (await table.find({}, { orderBy: [['value', 'asc']] })).map(toParameter)
    },
  }
  const page: QueryHandlerRegistration<{ grid: PageRequest }, PageResult<ParameterDto>> = {
    query: PageParameters,
    access: READ,
    validate: pageInput,
    async handle({ grid }, ctx) {
      const found = await tablePage(
        table,
        { views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(RESOURCE) } }] }, orderBy: [['value', 'asc']] },
        grid,
        { value: 'value', source: 'source' }
      )
      return { ...found, rows: found.rows.map(toParameter) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, ParameterDto> = {
    query: GetParameter,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input) {
      const row = await table.findOne({ id: input.id })
      if (!row) throw new NotFoundError(__('Yasal parametre bulunamadı.'))
      return toParameter(row)
    },
  }
  return [list, page, get]
}

export function parameterCommandHandlers(table: ScopedTable<ParameterRow>, rules: RecordRules<ParameterInput, ParameterRow>) {
  const create: CommandHandlerRegistration<ParameterInput, ParameterDto> = {
    command: CreateParameter,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = readParameterInput(r)
      r.done()
      return value
    },
    async handle(input, ctx) {
      const derived = await rules.write(input, ctx)
      const now = ctx.now().toISOString()
      const row: ParameterRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        ...columnsOf(input),
        ...derived,
        version: 1,
        created_at: now,
        updated_at: now,
      }
      await table.insert(row)
      ctx.audit.resource(RESOURCE, row.id)
      return toParameter(row)
    },
  }

  const update: CommandHandlerRegistration<ParameterInput & { id: string; version: number }, ParameterDto> = {
    command: UpdateParameter,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = readParameterInput(r)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before) throw new NotFoundError(__('Yasal parametre bulunamadı.'))
      const patch = { ...columnsOf(input), ...(await rules.write(input, ctx, before)), updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, input.version, patch)
      const after: ParameterRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, parameterChanges(before, after))
      return toParameter(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteParameter,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await table.lockForUpdate({ id: input.id })
      if (!row) throw new NotFoundError(__('Yasal parametre bulunamadı.'))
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
