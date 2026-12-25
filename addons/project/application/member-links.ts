/**
 * Ekip ve ücretler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/member-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListMemberLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type MemberLinkSource = 'baseUser'
export interface MemberLinks {
  readonly choices: Readonly<Record<MemberLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'project.member.read' } as const

export function memberLinkQueryHandlers(links: MemberLinks) {
  const choices: QueryHandlerRegistration<{ source: MemberLinkSource }, LinkOption[]> = {
    query: ListMemberLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as MemberLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
