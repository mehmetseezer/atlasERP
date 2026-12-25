/** Sabit kıymetler · Bekleyen edinimler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, Money, Quantity } from '@atlas/kernel'
import { processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPendingAcquisition,
  CardPendingAcquisition,
  IgnorePendingAcquisition,
  RestorePendingAcquisition,
  PendingAcquisitionMachine,
  ListAssets,
  ListPendingAcquisitionLinkChoices,
  GetPendingAcquisitionTimeline,
  GetPendingAcquisitionLimit,
  ListClasses,
  PagePendingAcquisitions,
  type PendingAcquisitionDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'pending-acquisitions'
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 4 }))
const money = (v: string) => Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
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

const financeVendorBillOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListPendingAcquisitionLinkChoices, { source: 'financeVendorBill' }))
const statusLabel = (id: string) => PendingAcquisitionMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'ignore': IgnorePendingAcquisition,
  'restore': RestorePendingAcquisition,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: PendingAcquisitionDto) {
  const allowed = await Promise.all(PendingAcquisitionMachine.transitions.map((t) => ctx.can(`assets.pending-acquisition.${t.id}`)))
  return {
    steps: processSteps(PendingAcquisitionMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(PendingAcquisitionMachine, record.status) },
    // "Karta dönüştür" düğmesi ekrandaki kart formunu gönderir.
    actions: PendingAcquisitionMachine.transitions
      .filter((t, i) => allowed[i] && t.id !== 'card')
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

/** Kaydın geçmişi, ekrandaki biçimiyle */
const timelineOf = async (ctx: HttpRequestContext, id: string) =>
  (await ctx.queries.ask(GetPendingAcquisitionTimeline, { id })).map((e) => ({
    icon: e.icon,
    title: e.title,
    text: [e.by ?? 'Sistem', e.text].filter(Boolean).join(' · '),
    time: new Date(e.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }),
  }))


/** Hızlı süzgecin alanları */
const FIELDS = [
  { value: 'invoiceNo', label: 'Fatura no' },
  { value: 'description', label: 'Açıklama' },
]

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PagePendingAcquisitions, { grid })
  return respond.view('assets::pending-acquisitions/index', {
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.invoiceNo, dmy(d.invoiceDate), d.description, num(d.qty), money(d.amount), statusLabel(d.status)],
      tone: stateTone(PendingAcquisitionMachine, d.status),
    })),
    links: { show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface CardValues {
  assetId: string
  classId: string
  code: string
  name: string
  count: string
}

async function page(
  ctx: HttpRequestContext,
  record: PendingAcquisitionDto,
  values: Partial<CardValues>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [bills, assets, classes, canCard, settings] = await Promise.all([
    financeVendorBillOptions(ctx),
    ctx.can('assets.asset.read').then((ok) => (ok ? ctx.queries.ask(ListAssets, {}) : [])),
    ctx.can('assets.asset-class.read').then((ok) => (ok ? ctx.queries.ask(ListClasses, {}) : [])),
    ctx.can('assets.pending-acquisition.card'),
    ctx.queries.ask(GetPendingAcquisitionLimit, {}),
  ])
  const flow = await process(ctx, record)
  const option = (d: { id: string; code: string; name: string }) => ({ value: d.id, label: `${d.code} · ${d.name}` })
  const linked = assets.find((d) => d.id === record.assetId)
  // Sınır birim başınadır: tutar, sınır × miktarı aşmıyorsa ipucu gösterilir.
  const allowance = Money.parse(settings.directExpenseLimit, 'TRY').times(Quantity.parse(record.qty, 'adet', 3))
  return respond.view(
    'assets::pending-acquisitions/form',
    {
      record,
      title: record.description,
      number: record.invoiceNo,
      details: [
        { label: 'Fatura no', value: record.invoiceNo },
        { label: 'Fatura tarihi', value: dmy(record.invoiceDate) },
        { label: 'Alış faturası', value: optionLabel(bills, record.vendorBillId) || '–' },
        { label: 'Miktar', value: num(record.qty) },
        { label: 'Tutar (TL, KDV hariç)', value: money(record.amount) },
        ...(linked ? [{ label: 'Sabit kıymet', value: `${linked.code} · ${linked.name}` }] : []),
      ],
      belowLimit: record.status === 'pending' && Money.parse(record.amount, 'TRY').compare(allowance) <= 0 ? money(settings.directExpenseLimit) : '',
      canCard: canCard && record.status === 'pending',
      values,
      options: { assetId: assets.filter((d) => d.status === 'draft').map(option), classId: classes.map(option) },
      ...flow,
      timeline: await timelineOf(ctx, record.id),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        card: ctx.url(`${PREFIX}.card`, { id: record.id }),
        act: (t: string) => ctx.url(`${PREFIX}.${t}`, { id: record.id }),
      },
    },
    status
  )
}

const defaults = (d: PendingAcquisitionDto): Partial<CardValues> => ({ name: d.description, count: '1' })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPendingAcquisition, { id: ctx.params.id! })
  return page(ctx, record, defaults(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

/** Karta dönüştür: taslak karta ekler ya da yeni kart açar. */
export async function card(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPendingAcquisition, { id: ctx.params.id! })
  const v: CardValues = {
    assetId: str(ctx.body.assetId),
    classId: str(ctx.body.classId),
    code: str(ctx.body.code),
    name: str(ctx.body.name),
    count: str(ctx.body.count),
  }
  try {
    const done = await ctx.commands.dispatch(CardPendingAcquisition, {
      id: record.id,
      version: Number(ctx.body.version) || record.version,
      ...(v.assetId ? { assetId: v.assetId } : { classId: v.classId, code: v.code, name: v.name, count: Number(v.count) || 1 }),
    })
    return respond.redirect(ctx.url('assets.show', { id: done.assetId! }))
  } catch (error) {
    return page(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetPendingAcquisition, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], { id: record.id, version: Number(ctx.body.version) || record.version })
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return page(ctx, record, defaults(record), { failure: formFailure(error) }, 422)
    }
  }
}
