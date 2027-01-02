/** İK'nın işe giriş ve çıkış listesine bordrodan gelen adımlar: ücret tanımı, çıkış hesabı, ibraname (ADR-0083). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, type ExtensionContext, type ExtensionRegistry, type QueryDefinition } from '@atlas/sdk'
import { EmploymentSteps, type EmploymentStepDto } from '@atlas/addon-hr/contracts'
import { ListContracts, ListTerminations } from '../../contracts/index.ts'

interface StepInput {
  readonly employeeId: string
  readonly phase: 'entry' | 'exit'
  readonly startDate: string
  readonly endDate: string | null
  readonly ended: boolean
}
/** Ücret bilgisi göremeyen kullanıcıda undefined; adım gösterilmez. */
async function visible<T>(ctx: ExtensionContext, query: QueryDefinition<Record<string, never>, T[]>): Promise<T[] | undefined> {
  try {
    return await ctx.queries.ask(query, {})
  } catch (error) {
    if (error instanceof AuthorizationError) return undefined
    throw error
  }
}
async function employmentSteps(x: StepInput, ctx: ExtensionContext): Promise<EmploymentStepDto[]> {
  const today = localDate(ctx.now())
  if (x.phase === 'entry') {
    const contracts = await visible(ctx, ListContracts)
    if (!contracts) return []
    const at = x.startDate > today ? x.startDate : today
    if (contracts.some((c) => c.employeeId === x.employeeId && c.validFrom <= at)) return [{ key: 'wage', state: 'done', title: __('Ücret tanımı'), detail: '', href: '', action: '' }]
    return [{ key: 'wage', state: 'todo', title: __('Ücret tanımını girin'), detail: __('Ücret tanımı olmayan personel bordroya girmez.'), href: '/payroll/contracts/new', action: __('Ücret tanımı aç') }]
  }
  const terminations = x.ended ? await visible(ctx, ListTerminations) : undefined
  if (!terminations) return []
  const row = terminations.find((r) => r.employeeId === x.employeeId && r.lastDay === x.endDate)
  if (!row) return [{ key: 'settlement', state: 'todo', title: __('Çıkış hesabını açın'), detail: __('Kıdem, ihbar ve kalan izin ücreti bordroda hesaplanır.'), href: '/payroll/terminations/new', action: __('Çıkış hesabı aç') }]
  const href = `/payroll/terminations/${row.id}`
  if (row.status !== 'approved') return [{ key: 'settlement', state: 'todo', title: __('Çıkış hesabını kesinleştirin'), detail: __('{number} taslak durumda.', { number: row.number }), href, action: __('Hesabı aç') }]
  return [
    { key: 'settlement', state: 'done', title: __('Çıkış hesabı'), detail: '', href: '', action: '' },
    { key: 'release', state: 'info', title: __('İbranameyi imzalatın'), detail: __('Çıkıştan en erken bir ay sonra imzalanırsa geçerlidir.'), href: `${href}/release`, action: __('İbranameyi aç') },
  ]
}

export const registerEmploymentSteps = (extensions: ExtensionRegistry): void => extensions.provide(EmploymentSteps, employmentSteps)
