/** Perakende satış · Fişler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateReceipt,
  DeleteReceipt,
  GetReceipt,
  PageReceipts,
  UpdateReceipt,
  ReceiptKindOptions,
  ReceiptStatusOptions,
  ListShifts,
  ListRegisters,
  ListStores,
  ListReceiptLinkChoices,
  GetReceiptCustomFields,
  type ReceiptDto,
  type ReceiptInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'receipts'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('pos.receipt.create'), ctx.can('pos.receipt.update'), ctx.can('pos.receipt.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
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

const shiftOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListShifts, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
  )
const registerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListRegisters, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const storeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListStores, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListReceiptLinkChoices, { source: 'baseUser' }))
const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListReceiptLinkChoices, { source: 'contactsPartner' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('pos.receipt.export')])
  return [
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetReceiptCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetReceiptCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, shiftChoices, registerChoices, storeChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    shiftOptions(ctx),
    registerOptions(ctx),
    storeOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: 'Fiş no' },
    { value: 'shiftId', label: 'Vardiya', options: shiftChoices },
    { value: 'registerId', label: 'Kasa', options: registerChoices },
    { value: 'storeId', label: 'Mağaza', options: storeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageReceipts, { grid })
  return respond.view('pos::receipts/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(ReceiptKindOptions, d.kind), optionLabel(ReceiptStatusOptions, d.status), optionLabel(shiftChoices, d.shiftId), optionLabel(registerChoices, d.registerId), optionLabel(storeChoices, d.storeId)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  storeId: string
  cashierId: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: ReceiptDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [shiftChoices, registerChoices, storeChoices, baseUserChoices, contactsPartnerChoices] = await Promise.all([shiftOptions(ctx), registerOptions(ctx), storeOptions(ctx), baseUserOptions(ctx), contactsPartnerOptions(ctx)])
  return respond.view(
    'pos::receipts/form',
    {
      record: record ?? null,
      title: record ? record.soldAt : 'Yeni fiş',
      number: record ? record.number : '',
      values,
      options: {
        storeId: withCurrent(storeChoices, values.storeId),
        cashierId: withCurrent(withMe(ctx, baseUserChoices), values.cashierId),
      },
      editable: record ? canUpdate : canCreate,
      system: record ? { kind: optionLabel(ReceiptKindOptions, record.kind), status: optionLabel(ReceiptStatusOptions, record.status), shiftId: optionLabel(shiftChoices, record.shiftId), registerId: optionLabel(registerChoices, record.registerId), partnerId: optionLabel(contactsPartnerChoices, record.partnerId), soldOn: dmy(record.soldOn), soldAt: record.soldAt, subtotal: money(record.subtotal), discountTotal: money(record.discountTotal), taxTotal: money(record.taxTotal), total: money(record.total), ecrReceiptNo: record.ecrReceiptNo, ecrStatus: record.ecrStatus, earchiveNo: record.earchiveNo, originalId: record.originalId, giftCardId: record.giftCardId, approvedById: record.approvedById, offline: record.offline ? 'Evet' : 'Hayır', offlineUuid: record.offlineUuid, buyer: record.buyer, reviewNote: record.reviewNote } : {},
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

const valuesOf = (d: ReceiptDto): Values => ({
  storeId: d.storeId ?? '',
  cashierId: d.cashierId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  storeId: str(ctx.body.storeId),
  cashierId: str(ctx.body.cashierId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.storeId ? { storeId: v.storeId } : {}),
    ...(v.cashierId ? { cashierId: v.cashierId } : {}),
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as ReceiptInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateReceipt, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetReceipt, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetReceipt, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateReceipt, {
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
  const record = await ctx.queries.ask(GetReceipt, { id: ctx.params.id! })
  return respond.view('pos::receipts/delete', {
    record,
    title: record.soldAt,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteReceipt, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetReceipt, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
