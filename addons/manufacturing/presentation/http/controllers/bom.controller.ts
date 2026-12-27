/** Üretim · Ürün reçeteleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateBom,
  DeleteBom,
  GetBom,
  PageBoms,
  UpdateBom,
  ActivateBom,
  ReviseBom,
  ArchiveBom,
  BomMachine,
  BomKindOptions,
  ListRoutings,
  ListBomLinkChoices,
  GetBomCustomFields,
  type BomDetailDto,
  type BomDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './bom-line.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'boms'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('manufacturing.bom.create'), ctx.can('manufacturing.bom.update'), ctx.can('manufacturing.bom.delete')])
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

const productVariantOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListBomLinkChoices, { source: 'productVariant' }))
const routingOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListRoutings, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => BomMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'activate': ActivateBom,
  'revise': ReviseBom,
  'archive': ArchiveBom,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: BomDetailDto) {
  const allowed = await Promise.all(BomMachine.transitions.map((t) => ctx.can(`manufacturing.bom.${t.id}`)))
  return {
    steps: processSteps(BomMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(BomMachine, record.status) },
    actions: BomMachine.transitions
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
  const [canExport] = await Promise.all([ctx.can('manufacturing.bom.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetBomCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetBomCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, productVariantChoices, routingChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    productVariantOptions(ctx),
    routingOptions(ctx),
  ])
  const fields = [
    { value: 'code', label: __('Reçete kodu') },
    { value: 'variantId', label: __('Mamul'), options: productVariantChoices },
    { value: 'revision', label: __('Sürüm') },
    { value: 'routingId', label: __('Rota'), options: routingChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageBoms, { grid })
  return respond.view('manufacturing::boms/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.code, optionLabel(productVariantChoices, d.variantId), d.revision, optionLabel(BomKindOptions, d.kind), num(d.qty), optionLabel(routingChoices, d.routingId), statusLabel(d.status)],
      tone: stateTone(BomMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  variantId: string
  revision: string
  kind: string
  qty: string
  routingId: string
  validFrom: string
  validTo: string
  isDefault: string
  notes: string
  lines: LineValues[]
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: BomDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [productVariantChoices, routingChoices] = await Promise.all([productVariantOptions(ctx), routingOptions(ctx)])
  const open = !record || record.status === BomMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const editable = record ? canUpdate && open : canCreate
  return respond.view(
    'manufacturing::boms/form',
    {
      record: record ?? null,
      title: record ? optionLabel(productVariantChoices, record.variantId) || record.code : __('Yeni ürün reçetesi'),
      number: record ? record.code : '',
      values,
      options: {
        variantId: withCurrent(productVariantChoices, values.variantId),
        kind: BomKindOptions,
        routingId: withCurrent(routingChoices, values.routingId),
      },
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
      deletable: !!record && canDelete && open,
      ...flow,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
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

const valuesOf = (d: BomDetailDto): Values => ({
  code: d.code,
  variantId: d.variantId ?? '',
  revision: d.revision,
  kind: d.kind ?? '',
  qty: d.qty ?? '',
  routingId: d.routingId ?? '',
  validFrom: d.validFrom ?? '',
  validTo: d.validTo ?? '',
  isDefault: d.isDefault ? 'true' : '',
  notes: d.notes,
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  variantId: str(ctx.body.variantId),
  revision: str(ctx.body.revision),
  kind: str(ctx.body.kind),
  qty: str(ctx.body.qty),
  routingId: str(ctx.body.routingId),
  validFrom: str(ctx.body.validFrom),
  validTo: str(ctx.body.validTo),
  isDefault: flag(ctx.body.isDefault) ? 'true' : '',
  notes: str(ctx.body.notes),
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    ...(v.variantId ? { variantId: v.variantId } : {}),
    revision: v.revision,
    ...(v.kind ? { kind: v.kind } : {}),
    ...(v.qty ? { qty: v.qty } : {}),
    ...(v.routingId ? { routingId: v.routingId } : {}),
    ...(v.validFrom ? { validFrom: v.validFrom } : {}),
    ...(v.validTo ? { validTo: v.validTo } : {}),
    isDefault: v.isDefault === 'true',
    notes: v.notes,
    lines: lineInputs(v.lines),
    ...(v.custom ? { custom: v.custom } : {}),
  }) as BomDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  revision: '1',
  kind: 'normal',
  qty: '1',
  isDefault: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateBom, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetBom, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetBom, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateBom, {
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
  const record = await ctx.queries.ask(GetBom, { id: ctx.params.id! })
  return respond.view('manufacturing::boms/delete', {
    record,
    title: record.code,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetBom, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteBom, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetBom, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
