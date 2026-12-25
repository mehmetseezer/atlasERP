/** Perakende satış · Vardiyalar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateShift,
  DeleteShift,
  GetShift,
  PageShifts,
  UpdateShift,
  ShiftStatusOptions,
  ListRegisters,
  ListStores,
  ListShiftLinkChoices,
  type ShiftDto,
  type ShiftInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'shifts'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('pos.shift.create'), ctx.can('pos.shift.update'), ctx.can('pos.shift.delete')])
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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

const registerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListRegisters, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const storeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListStores, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListShiftLinkChoices, { source: 'baseUser' }))
const financeInvoiceOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListShiftLinkChoices, { source: 'financeInvoice' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('pos.shift.export')])
  return [
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, registerChoices, storeChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    registerOptions(ctx),
    storeOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: 'Vardiya no' },
    { value: 'registerId', label: 'Kasa', options: registerChoices },
    { value: 'storeId', label: 'Mağaza', options: storeChoices },
    { value: 'cashierId', label: 'Kasiyer', options: baseUserChoices },
    { value: 'openedAt', label: 'Açılış' },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageShifts, { grid })
  return respond.view('pos::shifts/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(registerChoices, d.registerId), optionLabel(storeChoices, d.storeId), optionLabel(baseUserChoices, d.cashierId), optionLabel(ShiftStatusOptions, d.status), d.openedAt],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  registerId: string
  storeId: string
  cashierId: string
  openingCash: string
  note: string
}

async function form(
  ctx: HttpRequestContext,
  record: ShiftDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [registerChoices, storeChoices, baseUserChoices, financeInvoiceChoices] = await Promise.all([registerOptions(ctx), storeOptions(ctx), baseUserOptions(ctx), financeInvoiceOptions(ctx)])
  return respond.view(
    'pos::shifts/form',
    {
      record: record ?? null,
      title: record ? record.openedAt : 'Yeni vardiya',
      number: record ? record.number : '',
      values,
      options: {
        registerId: withCurrent(registerChoices, values.registerId),
        storeId: withCurrent(storeChoices, values.storeId),
        cashierId: withCurrent(withMe(ctx, baseUserChoices), values.cashierId),
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { status: optionLabel(ShiftStatusOptions, record.status), openedAt: record.openedAt, closedAt: record.closedAt, expectedCash: money(record.expectedCash), countedCash: money(record.countedCash), difference: money(record.difference), approvedById: optionLabel(baseUserChoices, record.approvedById), zReportNo: record.zReportNo, receiptCount: record.receiptCount === null ? '' : String(record.receiptCount), salesTotal: money(record.salesTotal), returnTotal: money(record.returnTotal), cashTotal: money(record.cashTotal), cardTotal: money(record.cardTotal), giftTotal: money(record.giftTotal), invoiceId: optionLabel(financeInvoiceChoices, record.invoiceId), returnInvoiceId: optionLabel(financeInvoiceChoices, record.returnInvoiceId), postError: record.postError } : {},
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

const valuesOf = (d: ShiftDto): Values => ({
  registerId: d.registerId ?? '',
  storeId: d.storeId ?? '',
  cashierId: d.cashierId ?? '',
  openingCash: d.openingCash ?? '',
  note: d.note,
})

const read = (ctx: HttpRequestContext): Values => ({
  registerId: str(ctx.body.registerId),
  storeId: str(ctx.body.storeId),
  cashierId: str(ctx.body.cashierId),
  openingCash: str(ctx.body.openingCash),
  note: str(ctx.body.note),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.registerId ? { registerId: v.registerId } : {}),
    ...(v.storeId ? { storeId: v.storeId } : {}),
    ...(v.cashierId ? { cashierId: v.cashierId } : {}),
    ...(v.openingCash ? { openingCash: v.openingCash } : {}),
    note: v.note,
  }) as ShiftInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateShift, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetShift, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetShift, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateShift, {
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
  const record = await ctx.queries.ask(GetShift, { id: ctx.params.id! })
  return respond.view('pos::shifts/delete', {
    record,
    title: record.openedAt,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteShift, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetShift, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
