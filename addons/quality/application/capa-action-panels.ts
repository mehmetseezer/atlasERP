/**
 * DÖF aksiyonları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/capa-action-panels.ts, görünüm resources/views/capa-actions/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { CapaActionMachine } from '../contracts/index.ts'
import { toCapaAction, visibleCapaAction } from './capa-action.ts'
import type { CapaActionRow } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { capaId: 'capa_id' } as const
type PanelField = keyof typeof COLUMNS
export interface CapaActionPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: quality.capa-action.read */
export const FindCapaActionsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, CapaActionPanelRow[]>(
  'quality.find-capa-actions-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function capaActionPanelQueryHandlers(table: ScopedTable<CapaActionRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, CapaActionPanelRow[]> = {
    query: FindCapaActionsForPanel,
    access: { permission: 'quality.capa-action.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(capaId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleCapaAction(ctx))).slice(0, LIMIT)
      return (found).map(toCapaAction).map((d) => ({
        id: d.id,
        cells: [d.subject, dmy(d.dueOn), dmy(d.doneOn), CapaActionMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
