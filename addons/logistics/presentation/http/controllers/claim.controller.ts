/** Nakliye · Hasar ve eksik mal: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateClaim,
  DeleteClaim,
  GetClaim,
  GetOrder,
  PageClaims,
  UpdateClaim,
  AcceptClaim,
  SettleClaim,
  RejectClaim,
  ClaimMachine,
  ClaimKindOptions,
  ClaimLiableOptions,
  ListOrders,
  ListClaimLinkChoices,
  type ClaimDto,
  type ClaimInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'claims'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.claim.create'), ctx.can('logistics.claim.update'), ctx.can('logistics.claim.delete')])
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

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: __('Ben') }, ...options]

const orderOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListOrders, {})).map((d) => ({ value: d.id, label: [d.number, d.cargo].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListClaimLinkChoices, { source: 'baseUser' }))
const financeInvoiceOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListClaimLinkChoices, { source: 'financeInvoice' }))
const statusLabel = (id: string) => ClaimMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof ClaimMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, ClaimDto>>> = {
  'accept': AcceptClaim,
  'settle': SettleClaim,
  'reject': RejectClaim,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'accept': ['agreedAmount'],
  'reject': ['closeReason'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: ClaimDto): Record<string, string> => ({
  agreedAmount: d.agreedAmount ?? '',
  closeReason: d.closeReason,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: ClaimDto) {
  const allowed = await Promise.all(ClaimMachine.transitions.map((t) => ctx.can(`logistics.claim.${t.id}`)))
  return {
    steps: processSteps(ClaimMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(ClaimMachine, record.status) },
    actions: ClaimMachine.transitions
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

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('logistics.claim.report'), ctx.can('logistics.claim.export')])
  return [
    ...(canReport ? [{ text: __('Hasar raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-losses`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, orderChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    orderOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Hasar no') },
    { value: 'orderId', label: __('Taşıma işi'), options: orderChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageClaims, { grid })
  return respond.view('logistics::claims/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(orderChoices, d.orderId), optionLabel(ClaimKindOptions, d.kind), dmy(d.foundOn), optionLabel(ClaimLiableOptions, d.liable), money(d.claimAmount), money(d.agreedAmount), money(d.recoverAmount), statusLabel(d.status)],
      tone: stateTone(ClaimMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  orderId: string
  kind: string
  foundOn: string
  description: string
  claimAmount: string
  agreedAmount: string
  liable: string
  recoverAmount: string
  policyNo: string
  ownerId: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: ClaimDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [orderChoices, baseUserChoices, financeInvoiceChoices] = await Promise.all([orderOptions(ctx), baseUserOptions(ctx), financeInvoiceOptions(ctx)])
  const open = !record || (ClaimMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'logistics::claims/form',
    {
      record: record ?? null,
      title: record ? record.description : __('Yeni hasar kaydı'),
      number: record ? record.number : '',
      values,
      options: {
        orderId: withCurrent(orderChoices, values.orderId),
        kind: ClaimKindOptions,
        liable: ClaimLiableOptions,
        ownerId: withCurrent(withMe(ctx, baseUserChoices), values.ownerId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { invoiceId: optionLabel(financeInvoiceChoices, record.invoiceId), closeReason: record.closeReason } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === ClaimMachine.initial,
      ...flow,
      canRecharge: !!record && !record.invoiceId && record.liable === 'carrier' && (record.status === 'accepted' || record.status === 'settled') && (await ctx.can('logistics.claim.recharge')),
      invoiceUrl: record?.invoiceId && (await ctx.can('finance.invoice.read')) ? `/finance/invoices/${record.invoiceId}` : '',
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        recharge: record ? ctx.url(`${PREFIX}.recharge`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: ClaimDto): Values => ({
  orderId: d.orderId ?? '',
  kind: d.kind ?? '',
  foundOn: d.foundOn ?? '',
  description: d.description,
  claimAmount: d.claimAmount ?? '',
  agreedAmount: d.agreedAmount ?? '',
  liable: d.liable ?? '',
  recoverAmount: d.recoverAmount ?? '',
  policyNo: d.policyNo,
  ownerId: d.ownerId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  orderId: str(ctx.body.orderId),
  kind: str(ctx.body.kind),
  foundOn: str(ctx.body.foundOn),
  description: str(ctx.body.description),
  claimAmount: str(ctx.body.claimAmount),
  agreedAmount: str(ctx.body.agreedAmount),
  liable: str(ctx.body.liable),
  recoverAmount: str(ctx.body.recoverAmount),
  policyNo: str(ctx.body.policyNo),
  ownerId: str(ctx.body.ownerId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.orderId ? { orderId: v.orderId } : {}),
    ...(v.kind ? { kind: v.kind } : {}),
    ...(v.foundOn ? { foundOn: v.foundOn } : {}),
    description: v.description,
    ...(v.claimAmount ? { claimAmount: v.claimAmount } : {}),
    ...(v.agreedAmount ? { agreedAmount: v.agreedAmount } : {}),
    ...(v.liable ? { liable: v.liable } : {}),
    ...(v.recoverAmount ? { recoverAmount: v.recoverAmount } : {}),
    policyNo: v.policyNo,
    ...(v.ownerId ? { ownerId: v.ownerId } : {}),
    notes: v.notes,
  }) as ClaimInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  foundOn: localDate(new Date()),
  liable: 'unknown',
  ownerId: ctx.userId ?? '',
})

/** İşin ekranından açılınca iş, teslim sonucu ve açıklaması dolu gelir. */
export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.query.order
  if (typeof id !== 'string' || !id) return form(ctx, undefined, defaults(ctx), {})
  const order = await ctx.queries.ask(GetOrder, { id })
  const kind = order.deliveryResult === 'short' ? 'short' : order.deliveryResult === 'damaged' ? 'damaged' : ''
  return form(ctx, undefined, { ...defaults(ctx), orderId: id, kind, description: order.deliveryNote.slice(0, 200) }, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateClaim, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetClaim, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetClaim, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateClaim, {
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
  const record = await ctx.queries.ask(GetClaim, { id: ctx.params.id! })
  return respond.view('logistics::claims/delete', {
    record,
    title: record.description,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Kayıt sayfası, yapılamayan işlemin hatasıyla */
export const failed = (ctx: HttpRequestContext, record: ClaimDto, failure: FormFailure) => form(ctx, record, valuesOf(record), { failure }, 422)

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetClaim, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteClaim, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetClaim, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
