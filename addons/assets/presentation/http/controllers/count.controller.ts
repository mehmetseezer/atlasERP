/** Sabit kıymetler · Kıymet sayımları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCount,
  DeleteCount,
  GetCount,
  GetCountLines,
  type CountResult,
  PageCounts,
  UpdateCount,
  StartCount,
  CompleteCount,
  CancelCount,
  CountMachine,
  ListLocations,
  ListCountLinkChoices,
  type CountDto,
  type CountInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'counts'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('assets.count.create'), ctx.can('assets.count.update'), ctx.can('assets.count.delete')])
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

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: __('Ben') }, ...options]

const locationOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListLocations, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListCountLinkChoices, { source: 'baseUser' }))
const statusLabel = (id: string) => CountMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'start': StartCount,
  'complete': CompleteCount,
  'cancel': CancelCount,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: CountDto) {
  const allowed = await Promise.all(CountMachine.transitions.map((t) => ctx.can(`assets.count.${t.id}`)))
  return {
    steps: processSteps(CountMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(CountMachine, record.status) },
    actions: CountMachine.transitions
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
    { value: 'number', label: __('Sayım no') },
    { value: 'locationId', label: __('Yer'), options: locationChoices },
    { value: 'counterUserId', label: __('Sayan'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageCounts, { grid })
  return respond.view('assets::counts/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, dmy(d.countedOn), optionLabel(locationChoices, d.locationId), optionLabel(baseUserChoices, d.counterUserId), statusLabel(d.status)],
      tone: stateTone(CountMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  countedOn: string
  locationId: string
  counterUserId: string
  notes: string
}

const RESULTS: Readonly<Record<CountResult, { readonly label: string; readonly tone: string }>> = translated({
  pending: { label: 'Bekliyor', tone: 'neutral' },
  found: { label: 'Bulundu', tone: 'success' },
  unexpected: { label: 'Beklenmeyen', tone: 'warning' },
  missing: { label: 'Eksik', tone: 'danger' },
})

/** Sayım satırları; bitmiş sayımda farklar üstte durur. */
async function sheet(ctx: HttpRequestContext, record: CountDto, locations: readonly Option[]) {
  if (record.status === 'draft') return null
  const lines = await ctx.queries.ask(GetCountLines, { id: record.id })
  const order: readonly CountResult[] = record.status === 'done' ? ['missing', 'unexpected', 'found', 'pending'] : ['pending', 'unexpected', 'found', 'missing']
  const count = (result: CountResult) => lines.filter((l) => l.result === result).length
  return {
    open: record.status === 'counting' && (await ctx.can('assets.count.update')),
    canTransfer: record.status === 'done' && !!record.locationId && count('unexpected') > 0 && (await ctx.can('assets.transfer.create')),
    summary: order.filter((r) => count(r)).map((r) => ({ label: RESULTS[r].label, value: String(count(r)) })),
    rows: [...lines]
      .sort((a, b) => order.indexOf(a.result) - order.indexOf(b.result))
      .map((l) => ({
        id: l.id,
        href: ctx.url('assets.show', { id: l.assetId }),
        code: l.code,
        name: l.name,
        serialNo: l.serialNo,
        location: l.expectedLocationId ? optionLabel(locations, l.expectedLocationId) : '',
        checked: l.result === 'found' || l.result === 'unexpected',
        note: l.note,
        ...RESULTS[l.result],
      })),
  }
}

/** Satır işlemi hata verince kayıt ekranı hatayla yeniden çizilir. */
export async function showFailure(ctx: HttpRequestContext, failure: FormFailure): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), { failure }, 422)
}

async function form(
  ctx: HttpRequestContext,
  record: CountDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [locationChoices, baseUserChoices] = await Promise.all([locationOptions(ctx), baseUserOptions(ctx)])
  const open = !record || record.status === CountMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'assets::counts/form',
    {
      record: record ?? null,
      title: record ? record.number : __('Yeni kıymet sayımı'),
      number: record ? record.number : '',
      values,
      options: {
        locationId: withCurrent(locationChoices, values.locationId),
        counterUserId: withCurrent(withMe(ctx, baseUserChoices), values.counterUserId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      sheet: record ? await sheet(ctx, record, locationChoices) : null,
      ...flow,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        scan: record ? ctx.url(`${PREFIX}.scan`, { id: record.id }) : '',
        lines: record ? ctx.url(`${PREFIX}.lines`, { id: record.id }) : '',
        transfer: record ? ctx.url(`${PREFIX}.transfer`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: CountDto): Values => ({
  countedOn: d.countedOn ?? '',
  locationId: d.locationId ?? '',
  counterUserId: d.counterUserId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  countedOn: str(ctx.body.countedOn),
  locationId: str(ctx.body.locationId),
  counterUserId: str(ctx.body.counterUserId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.countedOn ? { countedOn: v.countedOn } : {}),
    ...(v.locationId ? { locationId: v.locationId } : {}),
    ...(v.counterUserId ? { counterUserId: v.counterUserId } : {}),
    notes: v.notes,
  }) as CountInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  countedOn: localDate(new Date()),
  counterUserId: ctx.userId ?? '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateCount, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateCount, {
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
  const record = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  return respond.view('assets::counts/delete', {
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
    const record = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteCount, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
