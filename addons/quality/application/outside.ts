/** Başka modüllerin seçim listeleri: depo ve iş merkezi. */
import { AuthorizationError } from '@atlas/kernel'
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetInspectionLetterhead, ListOutsideChoices, type OutsideChoicesDto, type OutsideSource } from '../contracts/index.ts'
import type { Letterhead, QualityDeps } from './deps.ts'

export function outsideHandler({ s }: QualityDeps): QueryHandlerRegistration<{ readonly source: OutsideSource }, OutsideChoicesDto> {
  return {
    query: ListOutsideChoices,
    access: { permission: 'quality.workspace.read' },
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(warehouse|workcenter)$/ }) ?? ''
      r.done()
      return { source: source as OutsideSource }
    },
    async handle({ source }) {
      const load = source === 'warehouse' ? s.stock()?.warehouses : s.workcenters()?.list
      if (!load) return { installed: false, options: [] }
      try {
        return { installed: true, options: await load() }
      } catch (error) {
        // O modülü görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır.
        if (error instanceof AuthorizationError) return { installed: true, options: [] }
        throw error
      }
    },
  }
}

export const letterheadHandler = ({ s }: QualityDeps): QueryHandlerRegistration<Record<string, never>, Letterhead> => ({
  query: GetInspectionLetterhead,
  access: { permission: 'quality.inspection.read' },
  handle: () => s.letterhead(),
})
