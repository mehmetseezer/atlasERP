/**
 * Ücret tanımları: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/contract-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListContractLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type ContractLinkSource = 'hrEmployee'
export interface ContractLinks {
  readonly choices: Readonly<Record<ContractLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'payroll.contract.read' } as const

export function contractLinkQueryHandlers(links: ContractLinks) {
  const choices: QueryHandlerRegistration<{ source: ContractLinkSource }, LinkOption[]> = {
    query: ListContractLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(hrEmployee)$/ }) ?? ''
      r.done()
      return { source: source as ContractLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
