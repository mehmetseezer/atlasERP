/**
 * Personeller: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/employee-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListEmployeeLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type EmployeeLinkSource = 'baseUser'
export interface EmployeeLinks {
  readonly choices: Readonly<Record<EmployeeLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'hr.employee.read' } as const

export function employeeLinkQueryHandlers(links: EmployeeLinks) {
  const choices: QueryHandlerRegistration<{ source: EmployeeLinkSource }, LinkOption[]> = {
    query: ListEmployeeLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as EmployeeLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
