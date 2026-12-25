/**
 * Sürücüler: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/driver-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListDriverLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type DriverLinkSource = 'baseUser'
export interface DriverLinks {
  readonly choices: Readonly<Record<DriverLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'fleet.driver.read' } as const

export function driverLinkQueryHandlers(links: DriverLinks) {
  const choices: QueryHandlerRegistration<{ source: DriverLinkSource }, LinkOption[]> = {
    query: ListDriverLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as DriverLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
