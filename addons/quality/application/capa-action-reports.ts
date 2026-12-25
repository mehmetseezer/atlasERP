/**
 * DÖF aksiyonları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportCapaActions,
  type CapaActionDto,
} from '../contracts/index.ts'
import { toCapaAction, visibleCapaAction } from './capa-action.ts'
import type { CapaActionRow } from './rows.ts'

const EXPORT = { permission: 'quality.capa-action.export' } as const

export function capaActionReportQueryHandlers(table: ScopedTable<CapaActionRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, CapaActionDto[]> = {
    query: ExportCapaActions,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleCapaAction(ctx))).map(toCapaAction)
    },
  }
  return [all]
}
