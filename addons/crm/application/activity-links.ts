/**
 * Aktiviteler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/activity-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListActivityLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ActivityLinkSource = 'baseUser'
export interface ActivityLinks {
  readonly choices: Readonly<Record<ActivityLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'crm.activity.read' } as const

export function activityLinkQueryHandlers(links: ActivityLinks) {
  const choices: QueryHandlerRegistration<{ source: ActivityLinkSource }, LinkOption[]> = {
    query: ListActivityLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as ActivityLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
