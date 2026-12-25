/** Ekip üyeleri: başka modüllerin ekranındaki paneller (üreten: atlas make:entity). Kayıt yoksa panel görünmez. */
import type { ExtensionRegistry } from '@atlas/sdk'
import { TeamPanel } from '../../contracts/index.ts'
import { FindTeamMembersForPanel } from '../../application/team-member-panels.ts'

export function registerTeamMemberPanels(extensions: ExtensionRegistry): void {
  extensions.panel(TeamPanel, {
    id: 'team-member-team-panel',
    title: 'Ekip üyeleri',
    template: 'helpdesk::team-members/_panel',
    permission: 'helpdesk.team-member.read',
    async load(input, ctx) {
      const value = input.teamId
      if (!value) return undefined
      const rows = await ctx.queries.ask(FindTeamMembersForPanel, { field: 'teamId', value })
      return rows.length ? { rows } : undefined
    },
  })
}
