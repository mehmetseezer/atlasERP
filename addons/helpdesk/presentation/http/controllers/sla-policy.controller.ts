/** Destek · SLA politikaları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateSlaPolicy,
  DeleteSlaPolicy,
  GetSlaPolicy,
  ListSlaPolicies,
  UpdateSlaPolicy,
  DefaultSlaPolicies,
  LoadDefaultSlaPolicies,
  SlaPolicyPriorityOptions,
  ListCategories,
  ListSlaPolicyLinkChoices,
  type SlaPolicyDto,
  type SlaPolicyInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'sla-policies'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('helpdesk.sla-policy.create'), ctx.can('helpdesk.sla-policy.update'), ctx.can('helpdesk.sla-policy.delete')])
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

const categoryOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCategories, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const contactsPartnerGroupOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListSlaPolicyLinkChoices, { source: 'contactsPartnerGroup' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate], categoryChoices, contactsPartnerGroupChoices] = await Promise.all([
    ctx.queries.ask(ListSlaPolicies, {}),
    can(ctx),
    categoryOptions(ctx),
    contactsPartnerGroupOptions(ctx),
  ])
  return respond.view('helpdesk::sla-policies/index', {
    canCreate,
    // Kodu listede olmayan hazır kayıt varsa düğme görünür.
    loadable: canCreate && DefaultSlaPolicies.some((s) => !rows.some((d) => d.code === s.code)),
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.code, d.name, optionLabel(SlaPolicyPriorityOptions, d.priority), optionLabel(categoryChoices, d.categoryId), optionLabel(contactsPartnerGroupChoices, d.partnerGroupId), d.firstResponseMinutes === null ? '' : String(d.firstResponseMinutes)],
      })),
      [
        { value: 'code', label: __('Kod'), text: (r) => r.cells[0]! },
        { value: 'name', label: __('Politika adı'), text: (r) => r.cells[1]! },
        { value: 'categoryId', label: __('Yalnızca bu kategori'), text: (r) => r.cells[3]! },
        { value: 'partnerGroupId', label: __('Yalnızca bu cari grubu'), text: (r) => r.cells[4]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), defaults: ctx.url(`${PREFIX}.defaults`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  priority: string
  categoryId: string
  partnerGroupId: string
  firstResponseMinutes: string
  resolutionMinutes: string
  aroundTheClock: string
  pauseOnPending: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: SlaPolicyDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [categoryChoices, contactsPartnerGroupChoices] = await Promise.all([categoryOptions(ctx), contactsPartnerGroupOptions(ctx)])
  return respond.view(
    'helpdesk::sla-policies/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni sLA politikası'),
      number: record ? record.code : '',
      values,
      options: {
        priority: SlaPolicyPriorityOptions,
        categoryId: withCurrent(categoryChoices, values.categoryId),
        partnerGroupId: withCurrent(contactsPartnerGroupChoices, values.partnerGroupId),
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: SlaPolicyDto): Values => ({
  code: d.code,
  name: d.name,
  priority: d.priority ?? '',
  categoryId: d.categoryId ?? '',
  partnerGroupId: d.partnerGroupId ?? '',
  firstResponseMinutes: d.firstResponseMinutes === null ? '' : String(d.firstResponseMinutes),
  resolutionMinutes: d.resolutionMinutes === null ? '' : String(d.resolutionMinutes),
  aroundTheClock: d.aroundTheClock ? 'true' : '',
  pauseOnPending: d.pauseOnPending ? 'true' : '',
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  priority: str(ctx.body.priority),
  categoryId: str(ctx.body.categoryId),
  partnerGroupId: str(ctx.body.partnerGroupId),
  firstResponseMinutes: str(ctx.body.firstResponseMinutes),
  resolutionMinutes: str(ctx.body.resolutionMinutes),
  aroundTheClock: flag(ctx.body.aroundTheClock) ? 'true' : '',
  pauseOnPending: flag(ctx.body.pauseOnPending) ? 'true' : '',
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    ...(v.priority ? { priority: v.priority } : {}),
    ...(v.categoryId ? { categoryId: v.categoryId } : {}),
    ...(v.partnerGroupId ? { partnerGroupId: v.partnerGroupId } : {}),
    ...(v.firstResponseMinutes ? { firstResponseMinutes: Number(v.firstResponseMinutes) } : {}),
    ...(v.resolutionMinutes ? { resolutionMinutes: Number(v.resolutionMinutes) } : {}),
    aroundTheClock: v.aroundTheClock === 'true',
    pauseOnPending: v.pauseOnPending === 'true',
    active: v.active === 'true',
  }) as SlaPolicyInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  pauseOnPending: 'true',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function loadDefaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(LoadDefaultSlaPolicies, {})
  return respond.redirect(ctx.url(`${PREFIX}.index`))
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateSlaPolicy, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetSlaPolicy, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetSlaPolicy, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateSlaPolicy, {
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
  const record = await ctx.queries.ask(GetSlaPolicy, { id: ctx.params.id! })
  return respond.view('helpdesk::sla-policies/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteSlaPolicy, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetSlaPolicy, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
