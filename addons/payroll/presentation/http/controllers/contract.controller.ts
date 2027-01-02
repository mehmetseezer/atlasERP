/** Bordro · Ücret tanımları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateContract,
  DeleteContract,
  GetContract,
  PageContracts,
  UpdateContract,
  ContractWageTypeOptions,
  ContractWagePeriodOptions,
  ContractSgkStatusOptions,
  ContractDisabilityDegreeOptions,
  ListIncentives,
  ListContractLinkChoices,
  GetContractCustomFields,
  type ContractDto,
  type ContractInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'contracts'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.contract.create'), ctx.can('payroll.contract.update'), ctx.can('payroll.contract.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], value: string | undefined): Option[] =>
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

const hrEmployeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListContractLinkChoices, { source: 'hrEmployee' }))
const incentiveOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListIncentives, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('payroll.contract.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetContractCustomFields, {})
  if (!definitions.length) return undefined
  const body = ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  return Object.fromEntries(
    definitions.map((d) => {
      const raw = body[d.code]
      if (d.type === 'multiselect') return [d.code, Array.isArray(raw) ? raw : raw ? [raw] : []]
      return [d.code, Array.isArray(raw) ? raw.at(-1) : (raw ?? null)]
    })
  )
}

async function customSection(ctx: HttpRequestContext, id: string | undefined, given: Record<string, unknown> | undefined, failure: FormFailure | undefined) {
  const { definitions, values } = await ctx.queries.ask(GetContractCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, hrEmployeeChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    hrEmployeeOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Tanım no') },
    { value: 'employeeId', label: __('Personel'), options: hrEmployeeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageContracts, { grid })
  return respond.view('payroll::contracts/index', {
    canCreate,
    reports,
    bulk: (await ctx.can('payroll.contract.bulk')) ? [{ text: __('Toplu zam'), icon: 'ti ti-trending-up', href: ctx.url(`${PREFIX}.raise`) }, { text: __('Excel’den ücret aktar'), icon: 'ti ti-file-import', href: ctx.url(`${PREFIX}.import`) }] : [],
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(hrEmployeeChoices, d.employeeId), dmy(d.validFrom), d.isMinimumWage ? __('Evet') : __('Hayır'), optionLabel(ContractWageTypeOptions, d.wageType), optionLabel(ContractWagePeriodOptions, d.wagePeriod)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  validFrom: string
  isMinimumWage: string
  wageType: string
  wagePeriod: string
  amount: string
  sgkStatus: string
  incentiveId: string
  disabilityDegree: string
  besRate: string
  openingTaxBase: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: ContractDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [hrEmployeeChoices, incentiveChoices] = await Promise.all([hrEmployeeOptions(ctx), incentiveOptions(ctx)])
  return respond.view(
    'payroll::contracts/form',
    {
      record: record ?? null,
      title: record ? record.number : __('Yeni ücret tanımı'),
      number: record ? record.number : '',
      values,
      options: {
        employeeId: withCurrent(hrEmployeeChoices, values.employeeId),
        wageType: ContractWageTypeOptions,
        wagePeriod: ContractWagePeriodOptions,
        sgkStatus: ContractSgkStatusOptions,
        incentiveId: withCurrent(incentiveChoices, values.incentiveId),
        disabilityDegree: ContractDisabilityDegreeOptions,
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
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

const valuesOf = (d: ContractDto): Values => ({
  employeeId: d.employeeId ?? '',
  validFrom: d.validFrom ?? '',
  isMinimumWage: d.isMinimumWage ? 'true' : '',
  wageType: d.wageType ?? '',
  wagePeriod: d.wagePeriod ?? '',
  amount: d.amount ?? '',
  sgkStatus: d.sgkStatus ?? '',
  incentiveId: d.incentiveId ?? '',
  disabilityDegree: d.disabilityDegree ?? '',
  besRate: d.besRate ?? '',
  openingTaxBase: d.openingTaxBase ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  validFrom: str(ctx.body.validFrom),
  isMinimumWage: flag(ctx.body.isMinimumWage) ? 'true' : '',
  wageType: str(ctx.body.wageType),
  wagePeriod: str(ctx.body.wagePeriod),
  amount: str(ctx.body.amount),
  sgkStatus: str(ctx.body.sgkStatus),
  incentiveId: str(ctx.body.incentiveId),
  disabilityDegree: str(ctx.body.disabilityDegree),
  besRate: str(ctx.body.besRate),
  openingTaxBase: str(ctx.body.openingTaxBase),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.validFrom ? { validFrom: v.validFrom } : {}),
    isMinimumWage: v.isMinimumWage === 'true',
    ...(v.wageType ? { wageType: v.wageType } : {}),
    ...(v.wagePeriod ? { wagePeriod: v.wagePeriod } : {}),
    ...(v.amount ? { amount: v.amount } : {}),
    ...(v.sgkStatus ? { sgkStatus: v.sgkStatus } : {}),
    ...(v.incentiveId ? { incentiveId: v.incentiveId } : {}),
    ...(v.disabilityDegree ? { disabilityDegree: v.disabilityDegree } : {}),
    ...(v.besRate ? { besRate: v.besRate } : {}),
    ...(v.openingTaxBase ? { openingTaxBase: v.openingTaxBase } : {}),
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as ContractInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  isMinimumWage: '',
  wageType: 'gross',
  wagePeriod: 'monthly',
  sgkStatus: 'normal',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateContract, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetContract, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetContract, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateContract, {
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
  const record = await ctx.queries.ask(GetContract, { id: ctx.params.id! })
  return respond.view('payroll::contracts/delete', {
    record,
    title: record.number,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteContract, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetContract, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
