/** Personel belgeleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { EmployeePanel } from '../../contracts/index.ts'
import { FindEmployeeDocumentsForPanel } from '../../application/employee-document-panels.ts'

export function registerEmployeeDocumentPanels(extensions: ExtensionRegistry): void {
  extensions.panel(EmployeePanel, {
    id: 'employee-document-employee-panel',
    title: 'Belgeler',
    template: 'hr::employee-documents/_panel',
    permission: 'hr.employee-document.read',
    async load(input, ctx) {
      const value = input.employeeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindEmployeeDocumentsForPanel, { field: 'employeeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
