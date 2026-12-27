/** Aktiviteler: özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetActivityCustomFields } from '../contracts/index.ts'
import { visibleActivity, type ActivityRow } from './activity.ts'
import type { TeamDirectory } from './team-directory.ts'

const READ = { permission: 'crm.activity.read' } as const
const RESOURCE = 'crm.activity'

export function activityExtraQueryHandlers(teams: TeamDirectory, table: ScopedTable<ActivityRow>) {
  async function assertReadable(id: string, ctx: Parameters<typeof visibleActivity>[0]) {
    const row = await table.findOne({ id })
    if (!row || !(await visibleActivity(ctx, teams))(row)) throw new NotFoundError(__('Aktivite bulunamadı.'))
  }
  const custom: QueryHandlerRegistration<{ id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }> = {
    query: GetActivityCustomFields,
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
