/** Bordro · SGK teşvikleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __, translated, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateIncentive,
  DeleteIncentive,
  GetIncentive,
  PageIncentives,
  UpdateIncentive,
  IncentiveMethodOptions,
  IncentiveBaseOptions,
  type IncentiveDto,
  type IncentiveInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'incentives'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.incentive.create'), ctx.can('payroll.incentive.update'), ctx.can('payroll.incentive.delete')])
const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'code', label: 'Kod' },
  { value: 'name', label: 'Ad' },
  { value: 'lawNo', label: 'Kanun numarası (bildirge)' },
  { value: 'documentType', label: 'Belge türü (bildirge)' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate]] = await Promise.all([
    can(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageIncentives, { grid })
  return respond.view('payroll::incentives/index', {
    canCreate,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.code, d.name, d.lawNo, d.documentType, optionLabel(IncentiveMethodOptions, d.method), num(d.rate)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  lawNo: string
  documentType: string
  method: string
  rate: string
  base: string
  validFrom: string
  validTo: string
  isActive: string
}

async function form(
  ctx: HttpRequestContext,
  record: IncentiveDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'payroll::incentives/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni sGK teşviki'),
      number: record ? record.code : '',
      values,
      options: {
        method: IncentiveMethodOptions,
        base: IncentiveBaseOptions,
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: IncentiveDto): Values => ({
  code: d.code,
  name: d.name,
  lawNo: d.lawNo,
  documentType: d.documentType,
  method: d.method ?? '',
  rate: d.rate ?? '',
  base: d.base ?? '',
  validFrom: d.validFrom ?? '',
  validTo: d.validTo ?? '',
  isActive: d.isActive ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  lawNo: str(ctx.body.lawNo),
  documentType: str(ctx.body.documentType),
  method: str(ctx.body.method),
  rate: str(ctx.body.rate),
  base: str(ctx.body.base),
  validFrom: str(ctx.body.validFrom),
  validTo: str(ctx.body.validTo),
  isActive: flag(ctx.body.isActive) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    lawNo: v.lawNo,
    documentType: v.documentType,
    ...(v.method ? { method: v.method } : {}),
    ...(v.rate ? { rate: v.rate } : {}),
    ...(v.base ? { base: v.base } : {}),
    ...(v.validFrom ? { validFrom: v.validFrom } : {}),
    ...(v.validTo ? { validTo: v.validTo } : {}),
    isActive: v.isActive === 'true',
  }) as IncentiveInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  method: 'points',
  base: 'actual',
  isActive: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateIncentive, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetIncentive, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetIncentive, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateIncentive, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetIncentive, { id: ctx.params.id! })
  return respond.view('payroll::incentives/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteIncentive, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetIncentive, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
