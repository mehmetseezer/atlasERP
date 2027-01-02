/**
 * Adaydan fırsata tek adımda geçiş (ADR-0084): cari, ilgili kişi, fırsat ve istenirse teklif aynı transaction'da açılır. Biri
 * reddedilirse hiçbiri kalmaz. Adayın ara durumları (görüşüldü, nitelikli) kendi adımlarıyla geçilir.
 */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandBus, type CommandHandlerRegistration } from '@atlas/sdk'
import { ConvertLeadToOpportunity, CreateOpportunity, LeadMachine, QuoteOpportunity, type LeadToOpportunityInput, type OpportunityDetailDto } from '../contracts/index.ts'
import { applyLeadStep, leadChanges, visibleLead, type LeadActions, type LeadRow } from './lead.ts'
import { readOpportunityInput } from './opportunity.ts'
import { readOpportunityLines } from './opportunity-line.ts'
import type { CrmTables } from './tables.ts'
import type { TeamDirectory } from './team-directory.ts'

/** Adayla görüşülen kişi carinin ilgili kişisi olur (infrastructure/adapters/lead-conversion.ts). */
export interface PartnerPeople {
  exists(partnerId: string): Promise<boolean>
  /** Aynı adda kişi varsa dokunmaz; cari düzenleme izni yoksa atlar. */
  add(partnerId: string, person: { readonly name: string; readonly email: string; readonly phone: string }): Promise<void>
}

export function leadConversionHandler(t: Pick<CrmTables, 'leads' | 'activities'>, teams: TeamDirectory, actions: LeadActions, people: PartnerPeople, commands: () => CommandBus): CommandHandlerRegistration<LeadToOpportunityInput, OpportunityDetailDto> {
  return {
    command: ConvertLeadToOpportunity,
    access: { permission: 'crm.lead.convert' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const companyName = r.text('companyName', { max: 200 })
      const taxNumber = r.text('taxNumber', { max: 20 })
      const taxOfficeId = r.text('taxOfficeId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') })
      const quote = r.bool('quote') ?? false
      const partnerId = r.text('partnerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') })
      // Fırsatın alanları kendi kuralıyla okunur; cari henüz yoksa aranmaz.
      const o = new InputReader({ ...(input as object), partnerId: partnerId || id })
      const fields = readOpportunityInput(o)
      r.issues.push(...o.issues)
      const lines = readOpportunityLines(input, r)
      if (quote && !lines.length) r.issues.push({ path: 'lines', message: __('teklif için en az bir ürün girin') })
      r.done()
      return {
        id,
        version,
        ...(partnerId ? { partnerId } : {}),
        ...(companyName ? { companyName } : {}),
        ...(taxNumber ? { taxNumber } : {}),
        ...(taxOfficeId ? { taxOfficeId } : {}),
        name: fields.name,
        stageId: fields.stageId,
        ...(fields.expectedRevenue !== undefined ? { expectedRevenue: fields.expectedRevenue } : {}),
        ...(fields.expectedClose !== undefined ? { expectedClose: fields.expectedClose } : {}),
        lines,
        quote,
      }
    },
    async handle(input, ctx) {
      const before = await t.leads.lockForUpdate({ id: input.id })
      if (!before || !(await visibleLead(ctx, teams))(before)) throw new NotFoundError(__('Aday bulunamadı.'))
      if (!(LeadMachine.editable as readonly string[]).includes(before.status)) throw new ValidationError(__('Dönüştürülmüş ya da elenmiş aday fırsata çevrilemez.'), [])
      if (input.partnerId && input.partnerId !== before.partner_id && !(await people.exists(input.partnerId)))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'partnerId', message: __('cari bulunamadı') }])

      // Nitelikli adayın carisi açılmıştır; bilgisi cari kartından değişir.
      const patch: Partial<LeadRow> = {
        partner_id: input.partnerId ?? before.partner_id,
        stage_id: input.stageId,
        ...(input.companyName ? { company_name: input.companyName } : {}),
        ...(input.taxNumber ? { tax_number: input.taxNumber } : {}),
        ...(input.taxOfficeId ? { tax_office_id: input.taxOfficeId } : {}),
        // Sahipsiz adayı fırsata çeviren üstlenir.
        owner_id: before.owner_id ?? ctx.principal?.userId ?? null,
        updated_at: ctx.now().toISOString(),
      }
      let lead: LeadRow = { ...before, ...patch, version: await t.leads.updateVersioned({ id: before.id }, input.version, patch) }
      const step = async (id: 'contact' | 'qualify') => {
        lead = await applyLeadStep({ table: t.leads, actions }, ctx, lead, id)
      }
      if (lead.status === 'new') await step('contact')
      if (lead.status === 'contacted') await step('qualify')
      const partnerId = lead.partner_id!
      if (lead.contact_name) await people.add(partnerId, { name: lead.contact_name, email: lead.email, phone: lead.phone })

      const opportunity = await commands().dispatch(CreateOpportunity, {
        name: input.name,
        partnerId,
        stageId: input.stageId,
        ...(input.expectedRevenue !== undefined ? { expectedRevenue: input.expectedRevenue } : {}),
        ...(input.expectedClose !== undefined ? { expectedClose: input.expectedClose } : {}),
        ...(lead.owner_id ? { ownerId: lead.owner_id } : {}),
        ...(lead.campaign_id ? { campaignId: lead.campaign_id } : {}),
        lines: input.lines,
      })
      lead = await applyLeadStep({ table: t.leads, actions: { run: () => Promise.resolve(opportunity.id) } }, ctx, lead, 'convert')
      // Planlanmış görüşmeler fırsatla sürer; adaydaki geçmişten silinmez.
      await t.activities.update({ lead_id: lead.id, status: 'planned' }, { opportunity_id: opportunity.id })
      ctx.audit.resource('crm.lead', lead.id, leadChanges(before, lead))
      return input.quote ? commands().dispatch(QuoteOpportunity, { id: opportunity.id, version: opportunity.version }) : opportunity
    },
  }
}
