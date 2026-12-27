/** Web formu gönderiminden aday açılması (Modül Kitapçığı crm, "Kapsam": web formu ile aday oluşturma). */
import { AuthorizationError, NotFoundError, ValidationError, __, sourceText } from '@atlas/kernel'
import { EMAIL, InputReader, ID, type CommandBus, type CommandHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { CreateLead, LeadCompanySizeOptions, LeadIndustryOptions, SubmitWebForm, type LeadInput, type WebFormSubmission } from '../contracts/index.ts'
import type { LeadRow } from './lead.ts'
import type { WebFormRow } from './web-form.ts'

/** Çift tıklama ve sayfa yenileme aynı adayı ikinci kez açmaz. */
const REPEAT_MS = 10 * 60_000
const oneOf = (options: ReadonlyArray<{ readonly value: string }>, value: string | undefined) => options.some((o) => o.value === value)

export function webFormSubmissionCommandHandlers(forms: ScopedTable<WebFormRow>, leads: ScopedTable<LeadRow>, commands: () => CommandBus) {
  const submit: CommandHandlerRegistration<WebFormSubmission, void> = {
    command: SubmitWebForm,
    access: { permission: 'crm.lead.create' },
    validate(input) {
      const r = new InputReader(input)
      const formId = r.text('formId', { required: true, pattern: ID }) ?? ''
      const contactName = r.text('contactName', { required: true, max: 200 }) ?? ''
      const companyName = r.text('companyName', { max: 200 }) ?? ''
      const email = r.text('email', { required: true, max: 200, pattern: EMAIL, patternMessage: __('geçerli bir e-posta adresi yazın') }) ?? ''
      const phone = r.text('phone', { max: 40 }) ?? ''
      const industry = r.text('industry', { max: 40 }) ?? ''
      const companySize = r.text('companySize', { max: 40 }) ?? ''
      const message = r.text('message', { max: 2000 }) ?? ''
      const privacyRead = r.bool('privacyRead') ?? false
      const consentMarketing = r.bool('consentMarketing') ?? false
      if (!privacyRead) r.issues.push({ path: 'privacyRead', message: __('göndermek için aydınlatma metnini okuduğunuzu işaretleyin') })
      r.done()
      return { formId, contactName, companyName, email, phone, industry, companySize, message, privacyRead, consentMarketing }
    },
    async handle(input, ctx) {
      if (ctx.principal?.kind !== 'system') throw new AuthorizationError(__('Bu işlem yalnızca dışarıya açık web formundan çalışır.'))
      const form = await forms.lockForUpdate({ id: input.formId })
      if (!form?.active) throw new NotFoundError(__('Sayfa bulunamadı.'))
      if (form.phone_field === 'required' && !input.phone) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'phone', message: __('zorunlu alan') }])
      const companyName = input.companyName || input.contactName
      const now = ctx.now()
      const repeated = (await leads.find({ email: input.email, company_name: companyName }, { orderBy: [['created_at', 'desc']], limit: 5 })).some(
        (l) => l.message === (input.message ?? '') && now.getTime() - Date.parse(l.created_at) < REPEAT_MS
      )
      if (repeated) return
      // Formun sormadığı alan gönderilmişse yok sayılır.
      const consent = form.ask_consent === 1 && input.consentMarketing === true
      const lead = await commands().dispatch(CreateLead, {
        title: `${form.name}: ${companyName}`.slice(0, 200),
        companyName,
        contactName: input.contactName,
        email: input.email,
        message: input.message ?? '',
        consentMarketing: consent,
        ...(form.phone_field !== 'hidden' && input.phone ? { phone: input.phone } : {}),
        ...(form.ask_industry && oneOf(LeadIndustryOptions, input.industry) ? { industry: input.industry } : {}),
        ...(form.ask_company_size && oneOf(LeadCompanySizeOptions, input.companySize) ? { companySize: input.companySize } : {}),
        ...(form.source_id ? { sourceId: form.source_id } : {}),
        ...(form.campaign_id ? { campaignId: form.campaign_id } : {}),
        ...(form.owner_id ? { ownerId: form.owner_id } : {}),
      } as LeadInput)
      await ctx.activity.note(
        'crm.lead',
        lead.id,
        sourceText('"{name}" web formundan geldi. Aydınlatma metni okundu (formun {version}. sürümü).{ask_consent}', { name: form.name, version: form.version, ask_consent: form.ask_consent ? sourceText(' Pazarlama izni {consent}.', { consent: consent ? 'verildi' : 'verilmedi' }) : '' })
      )
      // Sürüm artmaz: formu o sırada düzenleyen kullanıcının kaydını bozmaz.
      await forms.update({ id: form.id }, { submission_count: form.submission_count + 1, last_submission_at: now.toISOString() })
      ctx.audit.resource('crm.lead', lead.id)
    },
  }
  return [submit]
}
