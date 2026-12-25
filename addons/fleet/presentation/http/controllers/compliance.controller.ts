/** Filo · Yasal takip: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCompliance,
  DeleteCompliance,
  GetCompliance,
  PageCompliances,
  UpdateCompliance,
  ComplianceTypeOptions,
  ListVehicles,
  ListComplianceLinkChoices,
  type ComplianceDto,
  type ComplianceInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'compliances'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('fleet.compliance.create'), ctx.can('fleet.compliance.update'), ctx.can('fleet.compliance.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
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
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: 'Listede olmayan kayıt' }]

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: 'Ben' }, ...options]

const vehicleOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListComplianceLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('fleet.compliance.export')])
  return [
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri; pano ve takvimde "yalnızca benimkiler" süzgeci (listede görünüm seçicidedir) */
export function complianceViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: 'Liste', icon: 'ti ti-list' },
    { name: 'calendar', text: 'Yasal takip takvimi', icon: 'ti ti-calendar' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    ...(current === 'index' ? [] : [{ text: mine ? 'Tümünü göster' : 'Yalnızca benimkiler', icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) }]),
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const complianceMine = <T extends { readonly driverUserId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.driverUserId === ctx.userId) : rows


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, vehicleChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    vehicleOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: 'Kayıt no' },
    { value: 'vehicleId', label: 'Araç', options: vehicleChoices },
    { value: 'driverUserId', label: 'Sürücünün kullanıcısı', options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageCompliances, { grid })
  return respond.view('fleet::compliances/index', {
    canCreate,
    views: complianceViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(vehicleChoices, d.vehicleId), optionLabel(baseUserChoices, d.driverUserId), optionLabel(ComplianceTypeOptions, d.type), dmy(d.validFrom), dmy(d.validTo)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  vehicleId: string
  type: string
  validFrom: string
  validTo: string
  policyNo: string
  insurer: string
  amount: string
  paidOn: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: ComplianceDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [vehicleChoices, baseUserChoices] = await Promise.all([vehicleOptions(ctx), baseUserOptions(ctx)])
  return respond.view(
    'fleet::compliances/form',
    {
      record: record ?? null,
      title: record ? record.policyNo : 'Yeni yasal takip',
      number: record ? record.number : '',
      values,
      options: {
        vehicleId: withCurrent(vehicleChoices, values.vehicleId),
        type: ComplianceTypeOptions,
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { driverUserId: optionLabel(baseUserChoices, record.driverUserId), remindedDays: record.remindedDays === null ? '' : String(record.remindedDays) } : {},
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

const valuesOf = (d: ComplianceDto): Values => ({
  vehicleId: d.vehicleId ?? '',
  type: d.type ?? '',
  validFrom: d.validFrom ?? '',
  validTo: d.validTo ?? '',
  policyNo: d.policyNo,
  insurer: d.insurer,
  amount: d.amount ?? '',
  paidOn: d.paidOn ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  vehicleId: str(ctx.body.vehicleId),
  type: str(ctx.body.type),
  validFrom: str(ctx.body.validFrom),
  validTo: str(ctx.body.validTo),
  policyNo: str(ctx.body.policyNo),
  insurer: str(ctx.body.insurer),
  amount: str(ctx.body.amount),
  paidOn: str(ctx.body.paidOn),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.vehicleId ? { vehicleId: v.vehicleId } : {}),
    ...(v.type ? { type: v.type } : {}),
    ...(v.validFrom ? { validFrom: v.validFrom } : {}),
    ...(v.validTo ? { validTo: v.validTo } : {}),
    policyNo: v.policyNo,
    insurer: v.insurer,
    ...(v.amount ? { amount: v.amount } : {}),
    ...(v.paidOn ? { paidOn: v.paidOn } : {}),
    notes: v.notes,
  }) as ComplianceInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  type: 'inspection',
  validFrom: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateCompliance, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCompliance, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCompliance, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateCompliance, {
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
  const record = await ctx.queries.ask(GetCompliance, { id: ctx.params.id! })
  return respond.view('fleet::compliances/delete', {
    record,
    title: record.policyNo,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteCompliance, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCompliance, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
