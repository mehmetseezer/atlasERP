/** Sabit kıymetler · Değer artışları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateImprovement,
  DeleteImprovement,
  GetImprovement,
  PageImprovements,
  UpdateImprovement,
  CompleteImprovement,
  ImprovementMachine,
  ListAssets,
  ListImprovementLinkChoices,
  type ImprovementDto,
  type ImprovementInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'improvements'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('assets.improvement.create'), ctx.can('assets.improvement.update'), ctx.can('assets.improvement.delete')])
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

const assetOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListAssets, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const financeVendorBillOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListImprovementLinkChoices, { source: 'financeVendorBill' }))
const statusLabel = (id: string) => ImprovementMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'complete': CompleteImprovement,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: ImprovementDto) {
  const allowed = await Promise.all(ImprovementMachine.transitions.map((t) => ctx.can(`assets.improvement.${t.id}`)))
  return {
    steps: processSteps(ImprovementMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(ImprovementMachine, record.status) },
    actions: ImprovementMachine.transitions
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

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('assets.improvement.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, assetChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    assetOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('İşlem no') },
    { value: 'assetId', label: __('Sabit kıymet'), options: assetChoices },
    { value: 'description', label: __('Açıklama') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageImprovements, { grid })
  return respond.view('assets::improvements/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(assetChoices, d.assetId), dmy(d.happenedOn), money(d.amount), d.extraLifeMonths === null ? '' : String(d.extraLifeMonths), d.description, statusLabel(d.status)],
      tone: stateTone(ImprovementMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  assetId: string
  happenedOn: string
  amount: string
  extraLifeMonths: string
  description: string
  vendorBillId: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: ImprovementDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [assetChoices, financeVendorBillChoices] = await Promise.all([assetOptions(ctx), financeVendorBillOptions(ctx)])
  const open = !record || record.status === ImprovementMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'assets::improvements/form',
    {
      record: record ?? null,
      title: record ? record.description : __('Yeni değer artışı'),
      number: record ? record.number : '',
      values,
      options: {
        assetId: withCurrent(assetChoices, values.assetId),
        vendorBillId: withCurrent(financeVendorBillChoices, values.vendorBillId),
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

const valuesOf = (d: ImprovementDto): Values => ({
  assetId: d.assetId ?? '',
  happenedOn: d.happenedOn ?? '',
  amount: d.amount ?? '',
  extraLifeMonths: d.extraLifeMonths === null ? '' : String(d.extraLifeMonths),
  description: d.description,
  vendorBillId: d.vendorBillId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  assetId: str(ctx.body.assetId),
  happenedOn: str(ctx.body.happenedOn),
  amount: str(ctx.body.amount),
  extraLifeMonths: str(ctx.body.extraLifeMonths),
  description: str(ctx.body.description),
  vendorBillId: str(ctx.body.vendorBillId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.assetId ? { assetId: v.assetId } : {}),
    ...(v.happenedOn ? { happenedOn: v.happenedOn } : {}),
    ...(v.amount ? { amount: v.amount } : {}),
    ...(v.extraLifeMonths ? { extraLifeMonths: Number(v.extraLifeMonths) } : {}),
    description: v.description,
    ...(v.vendorBillId ? { vendorBillId: v.vendorBillId } : {}),
    notes: v.notes,
  }) as ImprovementInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  happenedOn: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateImprovement, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetImprovement, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetImprovement, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateImprovement, {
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
  const record = await ctx.queries.ask(GetImprovement, { id: ctx.params.id! })
  return respond.view('assets::improvements/delete', {
    record,
    title: record.description,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetImprovement, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteImprovement, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetImprovement, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
