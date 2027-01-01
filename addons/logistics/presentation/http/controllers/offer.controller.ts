/** Nakliye · Nakliyeci teklifleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateOffer,
  DeleteOffer,
  GetOffer,
  PageOffers,
  UpdateOffer,
  AcceptOffer,
  RejectOffer,
  OfferMachine,
  ListOrders,
  ListCarriers,
  type OfferDto,
  type OfferInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'offers'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.offer.create'), ctx.can('logistics.offer.update'), ctx.can('logistics.offer.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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

const orderOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListOrders, {})).filter((d) => !d.hasLegs).map((d) => ({ value: d.id, label: [d.number, d.cargo].filter(Boolean).join(' · ') || d.id }))
  )
const carrierOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCarriers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const statusLabel = (id: string) => OfferMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'accept': AcceptOffer,
  'reject': RejectOffer,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: OfferDto) {
  const allowed = await Promise.all(OfferMachine.transitions.map((t) => ctx.can(`logistics.offer.${t.id}`)))
  return {
    steps: processSteps(OfferMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(OfferMachine, record.status) },
    actions: OfferMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          disabled: !ready,
          title: ready ? t.label : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], orderChoices, carrierChoices] = await Promise.all([
    can(ctx),
    orderOptions(ctx),
    carrierOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Teklif no') },
    { value: 'orderId', label: __('Taşıma işi'), options: orderChoices },
    { value: 'carrierId', label: __('Nakliyeci'), options: carrierChoices },
    { value: 'plate', label: __('Plaka') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageOffers, { grid })
  return respond.view('logistics::offers/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(orderChoices, d.orderId), optionLabel(carrierChoices, d.carrierId), money(d.amount), d.plate, dmy(d.availableOn), statusLabel(d.status)],
      tone: stateTone(OfferMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  orderId: string
  carrierId: string
  amount: string
  plate: string
  availableOn: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: OfferDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [orderChoices, carrierChoices] = await Promise.all([orderOptions(ctx), carrierOptions(ctx)])
  const open = !record || record.status === OfferMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'logistics::offers/form',
    {
      record: record ?? null,
      title: record ? record.plate : __('Yeni nakliyeci teklifi'),
      number: record ? record.number : '',
      values,
      options: {
        orderId: withCurrent(orderChoices, values.orderId),
        carrierId: withCurrent(carrierChoices, values.carrierId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      ...flow,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: OfferDto): Values => ({
  orderId: d.orderId ?? '',
  carrierId: d.carrierId ?? '',
  amount: d.amount ?? '',
  plate: d.plate,
  availableOn: d.availableOn ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  orderId: str(ctx.body.orderId),
  carrierId: str(ctx.body.carrierId),
  amount: str(ctx.body.amount),
  plate: str(ctx.body.plate),
  availableOn: str(ctx.body.availableOn),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.orderId ? { orderId: v.orderId } : {}),
    ...(v.carrierId ? { carrierId: v.carrierId } : {}),
    ...(v.amount ? { amount: v.amount } : {}),
    plate: v.plate,
    ...(v.availableOn ? { availableOn: v.availableOn } : {}),
    notes: v.notes,
  }) as OfferInput

/** "Araç ata" sayfasından gelen teklifte iş seçili açılır. */
export const create = (ctx: HttpRequestContext) => form(ctx, undefined, str(ctx.query.order) ? { orderId: str(ctx.query.order) } : {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateOffer, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOffer, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOffer, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateOffer, {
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
  const record = await ctx.queries.ask(GetOffer, { id: ctx.params.id! })
  return respond.view('logistics::offers/delete', {
    record,
    title: record.plate,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetOffer, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
      })
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteOffer, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetOffer, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
