/**
 * Projeler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/project-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListProjectLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ProjectLinkSource = 'contactsPartner' | 'baseUser' | 'baseTax'
export interface ProjectLinks {
  readonly choices: Readonly<Record<ProjectLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'project.project.read' } as const

export function projectLinkQueryHandlers(links: ProjectLinks) {
  const choices: QueryHandlerRegistration<{ source: ProjectLinkSource }, LinkOption[]> = {
    query: ListProjectLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(contactsPartner|baseUser|baseTax)$/ }) ?? ''
      r.done()
      return { source: source as ProjectLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
