/**
 * Ekip üyeleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/team-member-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTeamMemberLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type TeamMemberLinkSource = 'baseUser'
export interface TeamMemberLinks {
  readonly choices: Readonly<Record<TeamMemberLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'helpdesk.team-member.read' } as const

export function teamMemberLinkQueryHandlers(links: TeamMemberLinks) {
  const choices: QueryHandlerRegistration<{ source: TeamMemberLinkSource }, LinkOption[]> = {
    query: ListTeamMemberLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as TeamMemberLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
