/** Ekip ve ücretler: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { userNames } from './panel-names.ts'
import { ProjectPanel } from '../../contracts/index.ts'
import { FindMembersForPanel } from '../../application/member-panels.ts'

export function registerMemberPanels(extensions: ExtensionRegistry): void {
  extensions.panel(ProjectPanel, {
    id: 'member-project-panel',
    title: 'Ekip',
    template: 'project::members/_panel',
    permission: 'project.member.read',
    async load(input, ctx) {
      const value = input.projectId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindMembersForPanel, { field: 'projectId', value })
      if (!rows.length) return undefined
      const name = await userNames(ctx.queries)
      return { rows: rows.map((r) => ({ ...r, person: name(r.userId) })) }
    },
  })
}
