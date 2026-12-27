/** Mükerrer aday taraması ve adayın var olan cariye bağlanması (Modül Kitapçığı crm, iş kuralı 1 ve 3). */
import { NotFoundError, ValidationError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  FindLeadDuplicates,
  LeadMachine,
  LinkLeadPartner,
  type LeadDto,
  type LeadDuplicatesDto,
  type LeadMatchDto,
} from '../contracts/index.ts'
import { duplicateReasons, type DuplicateCandidate } from '../domain/duplicates.ts'
import { leadChanges, toLead, visibleLead, type LeadRow } from './lead.ts'
import { signalLead } from './lead-signals.ts'
import type { TeamDirectory } from './team-directory.ts'

const RESOURCE = 'crm.lead'
const notFound = () => new NotFoundError(__('Aday bulunamadı.'))

/** Cariler (infrastructure/adapters/lead-duplicates.ts); cari görme izni yoksa liste boş döner. */
export interface PartnerDirectory {
  list(): Promise<ReadonlyArray<DuplicateCandidate & { readonly id: string; readonly code: string }>>
  exists(id: string): Promise<boolean>
}

export function leadDuplicateQueryHandlers(teams: TeamDirectory, table: ScopedTable<LeadRow>, partners: PartnerDirectory) {
  const find: QueryHandlerRegistration<{ id: string }, LeadDuplicatesDto> = {
    query: FindLeadDuplicates,
    access: { permission: 'crm.lead.read' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const lead = await table.findOne({ id: input.id })
      const visible = await visibleLead(ctx, teams)
      if (!lead || !visible(lead)) throw notFound()
      const me: DuplicateCandidate = { email: lead.email, phone: lead.phone, name: lead.company_name }
      const others = (await table.find({}, { orderBy: [['created_at', 'desc']] }))
        // Cariye dönüşen adayın karşılığı zaten cari olarak görünür.
        .filter((r) => r.id !== lead.id && r.status !== 'converted')
        .map((row) => ({ row, reasons: duplicateReasons(me, { email: row.email, phone: row.phone, name: row.company_name }) }))
        .filter((x) => x.reasons.length)
      const matches: LeadMatchDto[] = [
        ...(await partners.list())
          .filter((p) => p.id !== lead.partner_id)
          .map((p) => ({ type: 'partner' as const, id: p.id, code: p.code, name: p.name, reasons: duplicateReasons(me, p) }))
          .filter((p) => p.reasons.length),
        ...others
          .filter((x) => visible(x.row))
          .map(({ row, reasons }) => ({ type: 'lead' as const, id: row.id, code: row.number, name: row.company_name, reasons })),
      ]
      return { matches, hidden: others.filter((x) => !visible(x.row)).length }
    },
  }
  return [find]
}

export function leadDuplicateCommandHandlers(teams: TeamDirectory, table: ScopedTable<LeadRow>, partners: PartnerDirectory) {
  const link: CommandHandlerRegistration<{ id: string; partnerId: string }, LeadDto> = {
    command: LinkLeadPartner,
    access: { permission: 'crm.lead.update' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const partnerId = r.text('partnerId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id, partnerId }
    },
    async handle(input, ctx) {
      const before = await table.lockForUpdate({ id: input.id })
      if (!before || !(await visibleLead(ctx, teams))(before)) throw notFound()
      if (!(LeadMachine.editable as readonly string[]).includes(before.status))
        throw new ValidationError(__('Dönüştürülmüş ya da elenmiş aday değiştirilemez.'), [])
      if (!(await partners.exists(input.partnerId)))
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'partnerId', message: __('cari bulunamadı') }])
      const patch = { partner_id: input.partnerId, updated_at: ctx.now().toISOString() }
      const version = await table.updateVersioned({ id: before.id }, before.version, patch)
      const after: LeadRow = { ...before, ...patch, version }
      ctx.audit.resource(RESOURCE, after.id, leadChanges(before, after))
      await signalLead(ctx, 'update', toLead(after), toLead(before))
      return toLead(after)
    },
  }
  return [link]
}
