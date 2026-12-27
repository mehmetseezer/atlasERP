/** Kalite · DÖF aksiyonları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCapaAction,
  DeleteCapaAction,
  GetCapaAction,
  PageCapaActions,
  UpdateCapaAction,
  CompleteCapaAction,
  ReopenCapaAction,
  CapaActionMachine,
  ListCapas,
  ListCapaActionLinkChoices,
  type CapaActionDto,
  type CapaActionInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'capa-actions'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('quality.capa-action.create'), ctx.can('quality.capa-action.update'), ctx.can('quality.capa-action.delete')])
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

const capaOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCapas, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListCapaActionLinkChoices, { source: 'baseUser' }))
const statusLabel = (id: string) => CapaActionMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof CapaActionMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, CapaActionDto>>> = {
  'complete': CompleteCapaAction,
  'reopen': ReopenCapaAction,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'complete': ['evidence'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: CapaActionDto): Record<string, string> => ({
  evidence: d.evidence,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: CapaActionDto) {
  const allowed = await Promise.all(CapaActionMachine.transitions.map((t) => ctx.can(`quality.capa-action.${t.id}`)))
  return {
    steps: processSteps(CapaActionMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(CapaActionMachine, record.status) },
    actions: CapaActionMachine.transitions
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
  const [canExport] = await Promise.all([ctx.can('quality.capa-action.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, capaChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    capaOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'subject', label: __('Aksiyon') },
    { value: 'capaId', label: __('DÖF'), options: capaChoices },
    { value: 'ownerId', label: __('Sorumlu'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageCapaActions, { grid })
  return respond.view('quality::capa-actions/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.subject, optionLabel(capaChoices, d.capaId), optionLabel(baseUserChoices, d.ownerId), dmy(d.dueOn), dmy(d.doneOn), statusLabel(d.status)],
      tone: stateTone(CapaActionMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  subject: string
  capaId: string
  ownerId: string
  dueOn: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: CapaActionDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [capaChoices, baseUserChoices] = await Promise.all([capaOptions(ctx), baseUserOptions(ctx)])
  const open = !record || record.status === CapaActionMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'quality::capa-actions/form',
    {
      record: record ?? null,
      title: record ? record.subject : __('Yeni DÖF aksiyonu'),
      number: record ? record.subject : '',
      values,
      options: {
        capaId: withCurrent(capaChoices, values.capaId),
        ownerId: withCurrent(withMe(ctx, baseUserChoices), values.ownerId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { doneOn: dmy(record.doneOn), evidence: record.evidence } : {},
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

const valuesOf = (d: CapaActionDto): Values => ({
  subject: d.subject,
  capaId: d.capaId ?? '',
  ownerId: d.ownerId ?? '',
  dueOn: d.dueOn ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  subject: str(ctx.body.subject),
  capaId: str(ctx.body.capaId),
  ownerId: str(ctx.body.ownerId),
  dueOn: str(ctx.body.dueOn),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    subject: v.subject,
    ...(v.capaId ? { capaId: v.capaId } : {}),
    ...(v.ownerId ? { ownerId: v.ownerId } : {}),
    ...(v.dueOn ? { dueOn: v.dueOn } : {}),
    notes: v.notes,
  }) as CapaActionInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  ownerId: ctx.userId ?? '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateCapaAction, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCapaAction, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCapaAction, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateCapaAction, {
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
  const record = await ctx.queries.ask(GetCapaAction, { id: ctx.params.id! })
  return respond.view('quality::capa-actions/delete', {
    record,
    title: record.subject,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetCapaAction, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteCapaAction, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCapaAction, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
