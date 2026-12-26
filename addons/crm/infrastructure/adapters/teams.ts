/** Satış ekipleri ve aylık hedefler (sales modülünün sorguları) */
import { AuthorizationError } from '@atlas/kernel'
import type { QueryBus } from '@atlas/sdk'
import { ListMonthlyTargets, ListSalesTeamMembers } from '@atlas/addon-sales/contracts'
import type { TeamDirectory } from '../../application/team-directory.ts'
import type { TargetSource } from '../../application/forecast.ts'

export const teamDirectory = (bus: () => QueryBus): TeamDirectory => {
  const teams = () => bus().ask(ListSalesTeamMembers, {})
  return {
    teams,
    ledBy: async (userId) => (await teams()).filter((t) => t.leaderId === userId).flatMap((t) => t.userIds),
  }
}

export const targetSource = (bus: () => QueryBus): TargetSource => ({
  /** Hedefleri görme izni yoksa tahmin hedefsiz gösterilir. */
  async ofYear(year) {
    try {
      return await bus().ask(ListMonthlyTargets, { year })
    } catch (error) {
      if (error instanceof AuthorizationError) return undefined
      throw error
    }
  },
})
