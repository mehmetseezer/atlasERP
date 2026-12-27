/** İnsan kaynakları · İzin hak edişleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateLeaveEntitlement,
  DeleteLeaveEntitlement,
  GetLeaveEntitlement,
  UpdateLeaveEntitlement,
  LeaveEntitlementSourceOptions,
  ListEmployees,
  ListLeaveBalances,
  RunDaily,
  ListLeaveTypes,
  PageLeaveEntitlements,
  type LeaveEntitlementDto,
  type LeaveEntitlementInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'leave-entitlements'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.leave-entitlement.create'), ctx.can('hr.leave-entitlement.update'), ctx.can('hr.leave-entitlement.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))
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

const employeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const leaveTypeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListLeaveTypes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('hr.leave-entitlement.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, employeeChoices, leaveTypeChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    employeeOptions(ctx),
    leaveTypeOptions(ctx),
  ])
  const fields = [
    { value: 'employeeId', label: __('Personel'), options: employeeChoices },
    { value: 'typeId', label: __('İzin türü'), options: leaveTypeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageLeaveEntitlements, { grid })
  return respond.view('hr::leave-entitlements/index', {
    canCreate,
    calculate: canCreate ? ctx.url(`${PREFIX}.calculate`) : '',
    saved: ctx.query.calculated ? __('{calculated} hak ediş eklendi.', { calculated: Number(ctx.query.calculated) || 0 }) : undefined,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(employeeChoices, d.employeeId), optionLabel(leaveTypeChoices, d.typeId), dmy(d.grantedOn), num(d.days), optionLabel(LeaveEntitlementSourceOptions, d.source), d.seniorityYear === null ? '' : String(d.seniorityYear)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  typeId: string
  grantedOn: string
  days: string
  source: string
  seniorityYear?: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: LeaveEntitlementDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [employeeChoices, leaveTypeChoices] = await Promise.all([employeeOptions(ctx), leaveTypeOptions(ctx)])
  return respond.view(
    'hr::leave-entitlements/form',
    {
      record: record ?? null,
      title: record ? __('İzin hak edişi') : __('Yeni izin hak edişi'),
      number: record ? '' : '',
      values,
      options: {
        employeeId: withCurrent(employeeChoices, values.employeeId),
        typeId: withCurrent(leaveTypeChoices, values.typeId),
        // Kıdem ve çıkış satırlarını sistem yazar; elle açılan kayıtta seçilemez.
        source: record ? LeaveEntitlementSourceOptions : LeaveEntitlementSourceOptions.filter((o) => o.value !== 'seniority' && o.value !== 'payout'),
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

const valuesOf = (d: LeaveEntitlementDto): Values => ({
  employeeId: d.employeeId ?? '',
  typeId: d.typeId ?? '',
  grantedOn: d.grantedOn ?? '',
  days: d.days ?? '',
  source: d.source ?? '',
  seniorityYear: d.seniorityYear === null ? '' : String(d.seniorityYear),
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  typeId: str(ctx.body.typeId),
  grantedOn: str(ctx.body.grantedOn),
  days: str(ctx.body.days),
  source: str(ctx.body.source),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.typeId ? { typeId: v.typeId } : {}),
    ...(v.grantedOn ? { grantedOn: v.grantedOn } : {}),
    ...(v.days ? { days: v.days } : {}),
    ...(v.source ? { source: v.source } : {}),
    notes: v.notes,
  }) as LeaveEntitlementInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  grantedOn: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateLeaveEntitlement, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLeaveEntitlement, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLeaveEntitlement, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateLeaveEntitlement, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, { ...valuesOf(record), ...v }, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLeaveEntitlement, { id: ctx.params.id! })
  return respond.view('hr::leave-entitlements/delete', {
    record,
    title: __('İzin hak edişi'),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteLeaveEntitlement, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetLeaveEntitlement, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

/** Yıl dönümü gelmiş hak edişleri zamanlanmış işi beklemeden yazar. */
export async function calculate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { accrued } = await ctx.commands.dispatch(RunDaily, {})
  return respond.redirect(`${ctx.url(`${PREFIX}.index`)}?calculated=${accrued}`)
}

/** Çalışan personelin yıllık izin bakiyeleri */
export async function balances(ctx: HttpRequestContext): Promise<HttpResponse> {
  const rows = await ctx.queries.ask(ListLeaveBalances, {})
  return respond.view('hr::leave-entitlements/balances', {
    rows: rows.map((r) => ({ id: r.employeeId, cells: [r.number, r.name, dmy(r.hiredOn), r.entitled, r.used, r.pending, r.remaining] })),
    links: { employee: (id: string) => ctx.url('employees.show', { id }) },
  })
}
