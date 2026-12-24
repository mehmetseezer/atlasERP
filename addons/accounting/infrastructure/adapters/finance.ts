/** Finansın dönem kontrolü noktasına katkı (finance iş kuralı 14; Mimari Kitapçık 4.4). */
import { allow, deny, type ExtensionRegistry } from '@atlas/sdk'
import { CanPostOnDate } from '@atlas/addon-finance/contracts'
import { IsPeriodOpen } from '../../contracts/index.ts'

export function registerFinancePeriodCheck(extensions: ExtensionRegistry): void {
  extensions.decide(CanPostOnDate, async ({ date }, ctx) => {
    const check = await ctx.queries.ask(IsPeriodOpen, { date, module: 'finance' })
    return check.open ? allow : deny(check.reason)
  })
}
