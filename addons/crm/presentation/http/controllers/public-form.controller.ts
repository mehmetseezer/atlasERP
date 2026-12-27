/** Dışarıya açık web formu (ADR-0042). Ziyaretçinin oturumu yoktur; sayfa yalnızca formun kendi alanlarını gösterir. */
import { NotFoundError, __, sourceText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetWebForm, LeadCompanySizeOptions, LeadIndustryOptions, SubmitWebForm, type WebFormDto } from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const FIELDS = ['contactName', 'companyName', 'email', 'phone', 'industry', 'companySize', 'message'] as const
const DONE = sourceText('Talebiniz bize ulaştı. En kısa sürede size döneceğiz.')

async function open(ctx: HttpRequestContext): Promise<WebFormDto> {
  const form = await ctx.queries.ask(GetWebForm, { id: ctx.linkedId! })
  if (!form.active) throw new NotFoundError(__('Sayfa bulunamadı.'))
  return form
}

function page(ctx: HttpRequestContext, form: WebFormDto, extra: { values?: Record<string, string>; failure?: FormFailure; done?: string }, status?: number): HttpResponse {
  return respond.view(
    'crm::web-forms/public',
    {
      form: { title: form.title, intro: form.intro, phoneField: form.phoneField, askIndustry: form.askIndustry, askCompanySize: form.askCompanySize, privacyText: form.privacyText, askConsent: form.askConsent },
      values: {},
      failure: null,
      done: '',
      options: { industry: LeadIndustryOptions, companySize: LeadCompanySizeOptions },
      action: ctx.url('public-form.submit', { token: ctx.params.token! }),
      ...extra,
    },
    status
  )
}

export const show = async (ctx: HttpRequestContext): Promise<HttpResponse> => page(ctx, await open(ctx), {})

export async function submit(ctx: HttpRequestContext): Promise<HttpResponse> {
  const form = await open(ctx)
  const done = form.thanks || __(DONE)
  // Tuzak alan: insan görmez, otomatik dolduran program doldurur. Başarılı görünür, aday açılmaz.
  if (str(ctx.body.website)) return page(ctx, form, { done })
  const values = Object.fromEntries(FIELDS.map((name) => [name, str(ctx.body[name])])) as Record<(typeof FIELDS)[number], string>
  const [privacyRead, consentMarketing] = [flag(ctx.body.privacyRead), flag(ctx.body.consentMarketing)]
  try {
    await ctx.commands.dispatch(SubmitWebForm, { formId: form.id, ...values, privacyRead, consentMarketing })
    return page(ctx, form, { done })
  } catch (error) {
    return page(ctx, form, { values: { ...values, privacyRead: privacyRead ? 'true' : '', consentMarketing: consentMarketing ? 'true' : '' }, failure: formFailure(error) }, 422)
  }
}
