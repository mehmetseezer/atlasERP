/** Kontrol maddesinin satırdan okunması */
import type { CheckKind } from '../domain/work.ts'
import type { WorkOrderCheckRow } from './rows.ts'

export const toCheck = (r: WorkOrderCheckRow) => ({
  kind: r.kind as CheckKind,
  mandatory: r.mandatory === 1,
  minValue: r.min_value,
  maxValue: r.max_value,
  answer: r.answer,
})
