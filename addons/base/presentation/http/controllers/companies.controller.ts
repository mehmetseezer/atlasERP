import { NotFoundError, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCompany,
  GetCompany,
  GetCompanyLogo,
  ListCompanies,
  RemoveCompanyLogo,
  SetCompanyLogo,
  UpdateCompany,
  type CompanyDto,
  type CompanyInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const FIELDS = [
  'code',
  'legalName',
  'tradeName',
  'taxNumber',
  'taxOffice',
  'mersisNo',
  'address',
  'phone',
  'email',
  'currencyCode',
] as const

const SAVED = (): Record<string, string> => ({
  '1': __('Şirket kaydedildi.'),
  logo: __('Logo kaydedildi. Yeni belge çıktılarında bu logo görünür.'),
  'logo-removed': __('Logo kaldırıldı.'),
})

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const companies = await ctx.queries.ask(ListCompanies, {
    includeInactive: true,
  })
  return respond.view('base::companies/index', {
    companies,
    canManage: await ctx.can('base.company.manage'),
    links: {
      create: ctx.url('companies.new'),
      show: (id: string) => ctx.url('companies.show', { id }),
    },
  })
}

function values(ctx: HttpRequestContext): Record<string, string> {
  const out: Record<string, string> = {}
  for (const f of FIELDS) out[f] = str(ctx.body[f])
  out.fiscalYearStart = str(ctx.body.fiscalYearStart) || '1'
  return out
}

function toInput(v: Record<string, string>): CompanyInput {
  const input: Record<string, unknown> = {
    code: v.code,
    legalName: v.legalName,
  }
  for (const f of FIELDS.slice(2)) input[f] = v[f]
  input.fiscalYearStart = Number(v.fiscalYearStart)
  return input as unknown as CompanyInput
}

async function form(
  ctx: HttpRequestContext,
  data: { company?: CompanyDto; values: Record<string, unknown> },
  extra: { failure?: FormFailure; saved?: string; canManage: boolean; logoError?: string },
  status?: number
): Promise<HttpResponse> {
  const action = data.company ? ctx.url('companies.update', { id: data.company.id }) : ctx.url('companies.store')
  return respond.view(
    'base::companies/form',
    {
      ...data,
      ...extra,
      // Logo dosyası şirkete aittir; başka şirketin kartında gösterilmez ve değiştirilmez.
      isCurrent: !!data.company && (await ctx.queries.ask(GetCompany, {})).id === data.company.id,
      links: {
        index: ctx.url('companies.index'),
        action,
        ...(data.company ? { logo: ctx.url('companies.logo.store', { id: data.company.id }), removeLogo: ctx.url('companies.logo.remove', { id: data.company.id }) } : {}),
      },
    },
    status
  )
}

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  return form(ctx, { values: { currencyCode: 'TRY', fiscalYearStart: '1' } }, { canManage: true })
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx)
  try {
    const company = await ctx.commands.dispatch(CreateCompany, toInput(v))
    return respond.redirect(`${ctx.url('companies.show', { id: company.id })}?saved=1`)
  } catch (error) {
    return form(ctx, { values: v }, { failure: formFailure(error), canManage: true }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const company = await ctx.queries.ask(GetCompany, { id: ctx.params.id! })
  return form(
    ctx,
    {
      company,
      values: { ...company, fiscalYearStart: String(company.fiscalYearStart) },
    },
    {
      canManage: await ctx.can('base.company.manage'),
      ...(SAVED()[str(ctx.query.saved)] ? { saved: SAVED()[str(ctx.query.saved)]! } : {}),
    }
  )
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const v = values(ctx)
  try {
    await ctx.commands.dispatch(UpdateCompany, {
      ...toInput(v),
      id,
      version: Number(ctx.body.version),
    })
    return respond.redirect(`${ctx.url('companies.show', { id })}?saved=1`)
  } catch (error) {
    const company = await ctx.queries.ask(GetCompany, { id })
    return form(ctx, { company, values: v }, { failure: formFailure(error), canManage: true }, 422)
  }
}

async function logoFailure(ctx: HttpRequestContext, message: string): Promise<HttpResponse> {
  const company = await ctx.queries.ask(GetCompany, { id: ctx.params.id! })
  return form(ctx, { company, values: { ...company, fiscalYearStart: String(company.fiscalYearStart) } }, { canManage: true, logoError: message }, 422)
}

export async function storeLogo(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const file = ctx.files.logo
  if (!file) return logoFailure(ctx, __('Dosya seçin.'))
  if (file.error) return logoFailure(ctx, file.error)
  try {
    await ctx.commands.dispatch(SetCompanyLogo, { id, name: file.name, data: file.bytes })
  } catch (error) {
    const { message, fields } = formFailure(error)
    return logoFailure(ctx, fields.logo ?? message)
  }
  return respond.redirect(`${ctx.url('companies.show', { id })}?saved=logo`)
}

export async function removeLogo(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    await ctx.commands.dispatch(RemoveCompanyLogo, { id })
  } catch (error) {
    return logoFailure(ctx, formFailure(error).message)
  }
  return respond.redirect(`${ctx.url('companies.show', { id })}?saved=logo-removed`)
}

/** Çalışılan şirketin logosu; adres logoyla birlikte değiştiğinden önbellekteki eski logo gösterilmez. */
export async function logo(ctx: HttpRequestContext): Promise<HttpResponse> {
  const found = await ctx.queries.ask(GetCompanyLogo, {})
  if (!found) throw new NotFoundError(__('Şirketin logosu yok.'))
  return { kind: 'download', filename: found.name, contentType: found.mime, body: found.data, inline: true }
}
