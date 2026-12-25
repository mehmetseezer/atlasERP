/** Sabit kıymetler · Elden çıkarmalar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, Money } from '@atlas/kernel'
import { localDate, processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateDisposal,
  DeleteDisposal,
  GetDisposal,
  UpdateDisposal,
  CompleteDisposal,
  DisposalMachine,
  DisposalKindOptions,
  ListAssets,
  ListDisposalLinkChoices,
  GetDisposalTimeline,
  GetDisposalLookups,
  PageDisposals,
  type DisposalDto,
  type DisposalInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'disposals'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('assets.disposal.create'), ctx.can('assets.disposal.update'), ctx.can('assets.disposal.delete')])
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

const assetOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListAssets, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const financeInvoiceOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListDisposalLinkChoices, { source: 'financeInvoice' }))
const statusLabel = (id: string) => DisposalMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'complete': CompleteDisposal,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: DisposalDto) {
  const allowed = await Promise.all(DisposalMachine.transitions.map((t) => ctx.can(`assets.disposal.${t.id}`)))
  return {
    steps: processSteps(DisposalMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(DisposalMachine, record.status) },
    actions: DisposalMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          disabled: !ready,
          title: ready ? t.label : `Bu durumda yapılamaz (şu an: ${statusLabel(record.status)})`,
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('assets.disposal.report'), ctx.can('assets.disposal.export')])
  return [
    ...(canReport ? [{ text: 'Elden çıkarma raporu', icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Kaydın geçmişi, ekrandaki biçimiyle */
const timelineOf = async (ctx: HttpRequestContext, id: string) =>
  (await ctx.queries.ask(GetDisposalTimeline, { id })).map((e) => ({
    icon: e.icon,
    title: e.title,
    text: [e.by ?? 'Sistem', e.text].filter(Boolean).join(' · '),
    time: new Date(e.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }),
  }))


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, assetChoices, lookups] = await Promise.all([
    can(ctx),
    outputs(ctx),
    assetOptions(ctx),
    ctx.queries.ask(GetDisposalLookups, {}),
  ])
  const fields = [
    { value: 'number', label: 'İşlem no' },
    { value: 'assetId', label: 'Sabit kıymet', options: assetChoices },
    { value: 'buyerId', label: 'Alıcı', options: lookups.buyers },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageDisposals, { grid })
  return respond.view('assets::disposals/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(assetChoices, d.assetId), optionLabel(DisposalKindOptions, d.kind), dmy(d.disposedOn), money(d.saleAmount), optionLabel(lookups.buyers, d.buyerId), statusLabel(d.status)],
      tone: stateTone(DisposalMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

const difference = (a: string | null, b: string | null) =>
  Money.parse(a ?? '0', 'TRY').subtract(Money.parse(b ?? '0', 'TRY')).toDecimalString()

interface Values {
  assetId: string
  kind: string
  disposedOn: string
  saleAmount: string
  buyerId: string
  saleTaxId: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: DisposalDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [assetChoices, financeInvoiceChoices, lookups] = await Promise.all([assetOptions(ctx), financeInvoiceOptions(ctx), ctx.queries.ask(GetDisposalLookups, {})])
  const assetLabel = record ? optionLabel(assetChoices, record.assetId) : ''
  const open = !record || record.status === DisposalMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'assets::disposals/form',
    {
      record: record ?? null,
      title: record ? assetLabel || record.number : 'Yeni elden çıkarma',
      number: record ? record.number : '',
      values,
      options: {
        assetId: withCurrent(assetChoices, values.assetId),
        kind: DisposalKindOptions,
        buyerId: withCurrent([...lookups.buyers], values.buyerId),
        saleTaxId: withCurrent([...lookups.taxes], values.saleTaxId),
      },
      result: record?.status === 'done'
        ? [
            { label: 'Edinim bedeli (TL)', value: money(record.cost) },
            { label: 'Birikmiş amortisman (TL)', value: money(record.accumulated) },
            { label: 'Net defter değeri (TL)', value: money(difference(record.cost, record.accumulated)) },
            ...(record.invoiceId ? [{ label: 'Satış faturası', value: optionLabel(financeInvoiceChoices, record.invoiceId) || 'Taslak açıldı' }] : []),
          ]
        : [],
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      ...flow,
      timeline: record ? await timelineOf(ctx, record.id) : [],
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

const valuesOf = (d: DisposalDto): Values => ({
  assetId: d.assetId ?? '',
  kind: d.kind ?? '',
  disposedOn: d.disposedOn ?? '',
  saleAmount: d.saleAmount ?? '',
  buyerId: d.buyerId,
  saleTaxId: d.saleTaxId,
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  assetId: str(ctx.body.assetId),
  kind: str(ctx.body.kind),
  disposedOn: str(ctx.body.disposedOn),
  saleAmount: str(ctx.body.saleAmount),
  buyerId: str(ctx.body.buyerId),
  saleTaxId: str(ctx.body.saleTaxId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.assetId ? { assetId: v.assetId } : {}),
    ...(v.kind ? { kind: v.kind } : {}),
    ...(v.disposedOn ? { disposedOn: v.disposedOn } : {}),
    ...(v.saleAmount ? { saleAmount: v.saleAmount } : {}),
    buyerId: v.buyerId,
    saleTaxId: v.saleTaxId,
    notes: v.notes,
  }) as DisposalInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  disposedOn: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateDisposal, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDisposal, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDisposal, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateDisposal, {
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
  const record = await ctx.queries.ask(GetDisposal, { id: ctx.params.id! })
  return respond.view('assets::disposals/delete', {
    record,
    title: record.number,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetDisposal, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteDisposal, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetDisposal, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
