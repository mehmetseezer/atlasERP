/** Filo · Yakıt kartı ekstresi: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCardLine,
  DeleteCardLine,
  GetCardLine,
  PageCardLines,
  UpdateCardLine,
  PostCardLine,
  IgnoreCardLine,
  ReopenCardLine,
  CardLineMachine,
  ListVehicles,
  ListFuelLogs,
  type CardLineDto,
  type CardLineInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'card-lines'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('fleet.card-line.create'), ctx.can('fleet.card-line.update'), ctx.can('fleet.card-line.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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

const vehicleOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
  )
const fuelLogOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListFuelLogs, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
  )
const statusLabel = (id: string) => CardLineMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof CardLineMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, CardLineDto>>> = {
  'post': PostCardLine,
  'ignore': IgnoreCardLine,
  'reopen': ReopenCardLine,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'post': ['vehicleId'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: CardLineDto): Record<string, string> => ({
  vehicleId: d.vehicleId ?? '',
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: CardLineDto) {
  const allowed = await Promise.all(CardLineMachine.transitions.map((t) => ctx.can(`fleet.card-line.${t.id}`)))
  return {
    steps: processSteps(CardLineMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(CardLineMachine, record.status) },
    actions: CardLineMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          ask: t.id in ASKS,
          disabled: !ready,
          title: ready ? t.label : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], vehicleChoices] = await Promise.all([
    can(ctx),
    vehicleOptions(ctx),
  ])
  const fields = [
    { value: 'plate', label: __('Plaka') },
    { value: 'vehicleId', label: __('Araç'), options: vehicleChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageCardLines, { grid })
  return respond.view('fleet::card-lines/index', {
    canCreate,
    importUrl: (await ctx.can('fleet.card-line.import')) ? ctx.url('card-lines.import') : '',
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.plate, optionLabel(vehicleChoices, d.vehicleId), dmy(d.fueledOn), num(d.liters), money(d.amount), d.odometer === null ? '' : String(d.odometer), statusLabel(d.status)],
      tone: stateTone(CardLineMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  plate: string
  vehicleId: string
  fueledOn: string
  liters: string
  amount: string
  odometer: string
  station: string
  cardNo: string
  receiptNo: string
}

async function form(
  ctx: HttpRequestContext,
  record: CardLineDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [vehicleChoices, fuelLogChoices] = await Promise.all([vehicleOptions(ctx), fuelLogOptions(ctx)])
  const open = !record || record.status === CardLineMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'fleet::card-lines/form',
    {
      record: record ?? null,
      title: record ? `${record.plate} ${dmy(record.fueledOn)}` : __('Yeni yakıt kartı satırı'),
      number: record ? record.plate : '',
      values,
      options: {
        vehicleId: withCurrent(vehicleChoices, values.vehicleId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { problem: record.problem, statement: record.statement, fuelLogId: optionLabel(fuelLogChoices, record.fuelLogId) } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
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

const valuesOf = (d: CardLineDto): Values => ({
  plate: d.plate,
  vehicleId: d.vehicleId ?? '',
  fueledOn: d.fueledOn ?? '',
  liters: d.liters ?? '',
  amount: d.amount ?? '',
  odometer: d.odometer === null ? '' : String(d.odometer),
  station: d.station,
  cardNo: d.cardNo,
  receiptNo: d.receiptNo,
})

const read = (ctx: HttpRequestContext): Values => ({
  plate: str(ctx.body.plate),
  vehicleId: str(ctx.body.vehicleId),
  fueledOn: str(ctx.body.fueledOn),
  liters: str(ctx.body.liters),
  amount: str(ctx.body.amount),
  odometer: str(ctx.body.odometer),
  station: str(ctx.body.station),
  cardNo: str(ctx.body.cardNo),
  receiptNo: str(ctx.body.receiptNo),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    plate: v.plate,
    ...(v.vehicleId ? { vehicleId: v.vehicleId } : {}),
    ...(v.fueledOn ? { fueledOn: v.fueledOn } : {}),
    ...(v.liters ? { liters: v.liters } : {}),
    ...(v.amount ? { amount: v.amount } : {}),
    ...(v.odometer ? { odometer: Number(v.odometer) } : {}),
    station: v.station,
    cardNo: v.cardNo,
    receiptNo: v.receiptNo,
  }) as CardLineInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateCardLine, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCardLine, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCardLine, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateCardLine, {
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
  const record = await ctx.queries.ask(GetCardLine, { id: ctx.params.id! })
  return respond.view('fleet::card-lines/delete', {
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
    const record = await ctx.queries.ask(GetCardLine, { id: ctx.params.id! })
    const asked = ASKS[transition] && Object.fromEntries(ASKS[transition].map((name) => [name, str(ctx.body[name])]))
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
        ...asked,
      })
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error), ...(asked ? { asking: { id: transition, values: asked } } : {}) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteCardLine, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCardLine, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
