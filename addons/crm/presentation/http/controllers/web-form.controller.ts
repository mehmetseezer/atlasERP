/** Müşteri ilişkileri · Web formları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateWebForm,
  DeleteWebForm,
  GetWebForm,
  PageWebForms,
  RenewWebFormLink,
  UpdateWebForm,
  WebFormPhoneFieldOptions,
  ListSources,
  ListCampaigns,
  ListWebFormLinkChoices,
  type WebFormDto,
  type WebFormInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'web-forms'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('crm.web-form.create'), ctx.can('crm.web-form.update'), ctx.can('crm.web-form.delete')])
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

const sourceOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListSources, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const campaignOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCampaigns, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListWebFormLinkChoices, { source: 'baseUser' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], sourceChoices, campaignChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    sourceOptions(ctx),
    campaignOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'name', label: __('Ad') },
    { value: 'sourceId', label: __('Kaynak'), options: sourceChoices },
    { value: 'campaignId', label: __('Kampanya'), options: campaignChoices },
    { value: 'ownerId', label: __('Gelen adayın sahibi'), options: baseUserChoices },
    { value: 'title', label: __('Başlık') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageWebForms, { grid })
  return respond.view('crm::web-forms/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.name, d.active ? __('Evet') : __('Hayır'), optionLabel(sourceChoices, d.sourceId), optionLabel(campaignChoices, d.campaignId), optionLabel(baseUserChoices, d.ownerId), d.title],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  active: string
  sourceId: string
  campaignId: string
  ownerId: string
  title: string
  intro: string
  phoneField: string
  askIndustry: string
  askCompanySize: string
  thanks: string
  privacyText: string
  askConsent: string
}

async function form(
  ctx: HttpRequestContext,
  record: WebFormDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [sourceChoices, campaignChoices, baseUserChoices] = await Promise.all([sourceOptions(ctx), campaignOptions(ctx), baseUserOptions(ctx)])
  const publicUrl = record ? ctx.fullUrl('public-form.show', { token: record.token }) : ''
  return respond.view(
    'crm::web-forms/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni web formu'),
      number: record ? record.name : '',
      values,
      options: {
        sourceId: withCurrent(sourceChoices, values.sourceId),
        campaignId: withCurrent(campaignChoices, values.campaignId),
        ownerId: withCurrent(baseUserChoices, values.ownerId),
        phoneField: WebFormPhoneFieldOptions,
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      ...extra,
      embed: `<iframe src="${publicUrl}" title="${(record?.title ?? '').replace(/["<>&]/g, '')}" style="width:100%;height:760px;border:0"></iframe>`,
      lastSubmission: record?.lastSubmissionAt ? new Date(record.lastSubmissionAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'medium', timeStyle: 'short' }) : '',
      links: {
        public: publicUrl,
        renew: record ? ctx.url(`${PREFIX}.renew`, { id: record.id }) : '',
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: WebFormDto): Values => ({
  name: d.name,
  active: d.active ? 'true' : '',
  sourceId: d.sourceId ?? '',
  campaignId: d.campaignId ?? '',
  ownerId: d.ownerId ?? '',
  title: d.title,
  intro: d.intro,
  phoneField: d.phoneField ?? '',
  askIndustry: d.askIndustry ? 'true' : '',
  askCompanySize: d.askCompanySize ? 'true' : '',
  thanks: d.thanks,
  privacyText: d.privacyText,
  askConsent: d.askConsent ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  active: flag(ctx.body.active) ? 'true' : '',
  sourceId: str(ctx.body.sourceId),
  campaignId: str(ctx.body.campaignId),
  ownerId: str(ctx.body.ownerId),
  title: str(ctx.body.title),
  intro: str(ctx.body.intro),
  phoneField: str(ctx.body.phoneField),
  askIndustry: flag(ctx.body.askIndustry) ? 'true' : '',
  askCompanySize: flag(ctx.body.askCompanySize) ? 'true' : '',
  thanks: str(ctx.body.thanks),
  privacyText: str(ctx.body.privacyText),
  askConsent: flag(ctx.body.askConsent) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    active: v.active === 'true',
    ...(v.sourceId ? { sourceId: v.sourceId } : {}),
    ...(v.campaignId ? { campaignId: v.campaignId } : {}),
    ...(v.ownerId ? { ownerId: v.ownerId } : {}),
    title: v.title,
    intro: v.intro,
    ...(v.phoneField ? { phoneField: v.phoneField } : {}),
    askIndustry: v.askIndustry === 'true',
    askCompanySize: v.askCompanySize === 'true',
    thanks: v.thanks,
    privacyText: v.privacyText,
    askConsent: v.askConsent === 'true',
  }) as WebFormInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
  phoneField: 'optional',
  askConsent: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateWebForm, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWebForm, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWebForm, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateWebForm, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

/** Yeni dışarıya açık adres verir; eskisi hemen kapanır. */
export async function renew(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.commands.dispatch(RenewWebFormLink, { id: ctx.params.id! })
  return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWebForm, { id: ctx.params.id! })
  return respond.view('crm::web-forms/delete', {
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
    await ctx.commands.dispatch(DeleteWebForm, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetWebForm, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
