/**
 * İş merkezleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/workcenter-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListWorkcenterLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type WorkcenterLinkSource = 'contactsPartner'
export interface WorkcenterLinks {
  readonly choices: Readonly<Record<WorkcenterLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'manufacturing.workcenter.read' } as const

export function workcenterLinkQueryHandlers(links: WorkcenterLinks) {
  const choices: QueryHandlerRegistration<{ source: WorkcenterLinkSource }, LinkOption[]> = {
    query: ListWorkcenterLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(contactsPartner)$/ }) ?? ''
      r.done()
      return { source: source as WorkcenterLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
