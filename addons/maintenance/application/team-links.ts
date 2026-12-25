/**
 * Bakım ekipleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/team-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListTeamLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type TeamLinkSource = 'baseUser'
export interface TeamLinks {
  readonly choices: Readonly<Record<TeamLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'maintenance.team.read' } as const

export function teamLinkQueryHandlers(links: TeamLinks) {
  const choices: QueryHandlerRegistration<{ source: TeamLinkSource }, LinkOption[]> = {
    query: ListTeamLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as TeamLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
