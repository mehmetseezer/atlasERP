/** Sabit kıymetler · Kıymet transferleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTransfer,
  DeleteTransfer,
  GetTransfer,
  PageTransfers,
  UpdateTransfer,
  CompleteTransfer,
  TransferMachine,
  ListLocations,
  ListTransferLinkChoices,
  type TransferDetailDto,
  type TransferDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './transfer-line.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'transfers'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('assets.transfer.create'), ctx.can('assets.transfer.update'), ctx.can('assets.transfer.delete')])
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
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

const locationOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListLocations, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTransferLinkChoices, { source: 'baseUser' }))
const statusLabel = (id: string) => TransferMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'complete': CompleteTransfer,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: TransferDetailDto) {
  const allowed = await Promise.all(TransferMachine.transitions.map((t) => ctx.can(`assets.transfer.${t.id}`)))
  return {
    steps: processSteps(TransferMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(TransferMachine, record.status) },
    actions: TransferMachine.transitions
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
  const [[canCreate], locationChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    locationOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('İşlem no') },
    { value: 'locationId', label: __('Yeni yer'), options: locationChoices },
    { value: 'custodianUserId', label: __('Yeni sorumlu'), options: baseUserChoices },
    { value: 'costCenter', label: __('Yeni masraf merkezi kodu') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageTransfers, { grid })
  return respond.view('assets::transfers/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, dmy(d.happenedOn), optionLabel(locationChoices, d.locationId), optionLabel(baseUserChoices, d.custodianUserId), d.costCenter, statusLabel(d.status)],
      tone: stateTone(TransferMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  happenedOn: string
  locationId: string
  custodianUserId: string
  costCenter: string
  notes: string
  lines: LineValues[]
}

async function form(
  ctx: HttpRequestContext,
  record: TransferDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [locationChoices, baseUserChoices] = await Promise.all([locationOptions(ctx), baseUserOptions(ctx)])
  const open = !record || record.status === TransferMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const editable = record ? canUpdate && open : canCreate
  return respond.view(
    'assets::transfers/form',
    {
      record: record ?? null,
      title: record ? record.costCenter : __('Yeni kıymet transferi'),
      number: record ? record.number : '',
      values,
      options: {
        locationId: withCurrent(locationChoices, values.locationId),
        custodianUserId: withCurrent(baseUserChoices, values.custodianUserId),
      },
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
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

const valuesOf = (d: TransferDetailDto): Values => ({
  happenedOn: d.happenedOn ?? '',
  locationId: d.locationId ?? '',
  custodianUserId: d.custodianUserId ?? '',
  costCenter: d.costCenter,
  notes: d.notes,
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  happenedOn: str(ctx.body.happenedOn),
  locationId: str(ctx.body.locationId),
  custodianUserId: str(ctx.body.custodianUserId),
  costCenter: str(ctx.body.costCenter),
  notes: str(ctx.body.notes),
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.happenedOn ? { happenedOn: v.happenedOn } : {}),
    ...(v.locationId ? { locationId: v.locationId } : {}),
    ...(v.custodianUserId ? { custodianUserId: v.custodianUserId } : {}),
    costCenter: v.costCenter,
    notes: v.notes,
    lines: lineInputs(v.lines),
  }) as TransferDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  happenedOn: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateTransfer, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateTransfer, {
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
  const record = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  return respond.view('assets::transfers/delete', {
    record,
    title: record.costCenter,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteTransfer, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
