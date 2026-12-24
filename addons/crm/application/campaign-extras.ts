/** Kampanyalar: özel alanlar (üreten: atlas make:entity). */
import { NotFoundError } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type HandlerContext, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetCampaignCustomFields } from '../contracts/index.ts'
import { type CampaignRow } from './campaign.ts'

const READ = { permission: 'crm.campaign.read' } as const
const RESOURCE = 'crm.campaign'

export function campaignExtraQueryHandlers(table: ScopedTable<CampaignRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError('Kampanya bulunamadı.')
  }
  const custom: QueryHandlerRegistration<{ id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }> = {
    query: GetCampaignCustomFields,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { pattern: ID })
      r.done()
      return id ? { id } : {}
    },
    async handle(input, ctx) {
      const definitions = await ctx.customFields.definitions(RESOURCE)
      if (!input.id) return { definitions, values: {} }
      await assertReadable(input.id, ctx)
      return { definitions, values: await ctx.customFields.values(RESOURCE, input.id) }
    },
  }
  return [custom]
}
