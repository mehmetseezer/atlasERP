/** Ekranların ortak seçim listeleri. Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
import { AuthorizationError } from '@atlas/kernel'
import type { HttpRequestContext, QueryDefinition } from '@atlas/sdk'
import { ListDepartments, ListEmployees, ListLeaveTypes, ListPositions, ListTerminationCodes } from '../../../contracts/index.ts'

export interface Option {
  readonly value: string
  readonly label: string
}
async function options<T extends { readonly id: string }>(ctx: HttpRequestContext, query: QueryDefinition<Record<string, never>, T[]>, label: (row: T) => string, keep: (row: T) => boolean = () => true): Promise<Option[]> {
  try {
    return (await ctx.queries.ask(query, {})).filter(keep).map((row) => ({ value: row.id, label: label(row) }))
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}
export const departmentOptions = (ctx: HttpRequestContext) => options(ctx, ListDepartments, (d) => `${d.code} · ${d.name}`, (d) => d.isActive)
export const positionOptions = (ctx: HttpRequestContext) => options(ctx, ListPositions, (d) => `${d.code} · ${d.name}`, (d) => d.isActive)
export const managerOptions = (ctx: HttpRequestContext) => options(ctx, ListEmployees, (d) => `${d.number} · ${d.name}`, (d) => d.stage === 'active')
export const leaveTypeOptions = (ctx: HttpRequestContext) => options(ctx, ListLeaveTypes, (d) => d.name, (d) => d.isActive && !d.requiresDocument)
export const terminationCodeOptions = (ctx: HttpRequestContext) => options(ctx, ListTerminationCodes, (d) => `${d.code} · ${d.name}`, (d) => d.isActive)
