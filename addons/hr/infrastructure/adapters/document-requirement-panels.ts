/** Belge zorunlulukları: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { DocumentTypePanel } from '../../contracts/index.ts'
import { FindDocumentRequirementsForPanel } from '../../application/document-requirement-panels.ts'

export function registerDocumentRequirementPanels(extensions: ExtensionRegistry): void {
  extensions.panel(DocumentTypePanel, {
    id: 'document-requirement-document-type-panel',
    title: 'İstendiği pozisyonlar',
    template: 'hr::document-requirements/_panel',
    permission: 'hr.document-requirement.read',
    async load(input, ctx) {
      const value = input.documentTypeId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindDocumentRequirementsForPanel, { field: 'typeId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
