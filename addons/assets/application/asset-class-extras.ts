/** Kıymet sınıfları: özel alanlar (üreten: atlas make:entity). */
import { NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type CustomFieldDefinition, type CustomFieldValues, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { GetAssetClassCustomFields } from '../contracts/index.ts'
import { type AssetClassRow } from './asset-class.ts'

const READ = { permission: 'assets.asset-class.read' } as const
const RESOURCE = 'assets.asset-class'

export function assetClassExtraQueryHandlers(table: ScopedTable<AssetClassRow>) {
  async function assertReadable(id: string, _ctx: unknown) {
    const row = await table.findOne({ id })
    if (!row) throw new NotFoundError(__('Kıymet sınıfı bulunamadı.'))
  }
  const custom: QueryHandlerRegistration<{ id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }> = {
    query: GetAssetClassCustomFields,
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
