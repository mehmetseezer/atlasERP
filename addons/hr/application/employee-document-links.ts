/**
 * Personel belgeleri: başka kayıtlardan okunan bilgiler (üreten: atlas make:entity). Kaynak sorgular
 * infrastructure/adapters/employee-document-links.ts içindedir; burada yalnızca modülün kendi sorgusu vardır.
 */
import { InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ListEmployeeDocumentLinkChoices } from '../contracts/index.ts'

export interface LinkOption {
  readonly value: string
  readonly label: string
}
export type EmployeeDocumentLinkSource = 'baseUser'
export interface EmployeeDocumentLinks {
  readonly choices: Readonly<Record<EmployeeDocumentLinkSource, () => Promise<LinkOption[]>>>
}

const READ = { permission: 'hr.employee-document.read' } as const

export function employeeDocumentLinkQueryHandlers(links: EmployeeDocumentLinks) {
  const choices: QueryHandlerRegistration<{ source: EmployeeDocumentLinkSource }, LinkOption[]> = {
    query: ListEmployeeDocumentLinkChoices,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const source = r.text('source', { required: true, pattern: /^(baseUser)$/ }) ?? ''
      r.done()
      return { source: source as EmployeeDocumentLinkSource }
    },
    handle: (input) => links.choices[input.source](),
  }
  return [choices]
}
