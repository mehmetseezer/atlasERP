/** Bordro · Toplu zam, ücret listesi aktarma ve ücret hesaplayıcı (ADR-0085). */
import { __, amountText, dateText } from '@atlas/kernel'
import { localDate, respond, shiftMonth, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ApplyWageRaise,
  ContractDisabilityDegreeOptions,
  ContractSgkStatusOptions,
  ContractWagePeriodOptions,
  ContractWageTypeOptions,
  ImportWages,
  ListIncentives,
  ListPayrollPeople,
  PreviewWageImport,
  PreviewWageRaise,
  SimulateWage,
  type WageImportPreviewDto,
  type WageRaisePreviewDto,
  type WageRaiseRule,
  type WageSimulationInput,
  type WageSimulationRowDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, trMoney, type FormFailure } from '../form-errors.ts'
import { pastedContent } from './monthly.controller.ts'

const today = () => localDate(new Date())
const label = (options: ReadonlyArray<{ value: string; label: string }>, value: string) => options.find((o) => o.value === value)?.label ?? ''
const list = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === 'string' && !!x)

// --- Toplu zam ----------------------------------------------------------------------------------

interface RaiseValues {
  month: string
  method: string
  value: string
  roundTo: string
  department: string
  raiseToMinimum: boolean
}
async function raisePage(ctx: HttpRequestContext, values: RaiseValues, extra: { failure?: FormFailure; preview?: WageRaisePreviewDto; raised?: number } = {}): Promise<HttpResponse> {
  const people = await ctx.queries.ask(ListPayrollPeople, {})
  const p = extra.preview
  const posted = list(ctx.body.employeeIds)
  const applying = str(ctx.body.intent) === 'apply'
  return respond.view(
    'payroll::contracts/raise',
    {
      values,
      failure: extra.failure ?? null,
      saved: extra.raised ? __('{count} kişinin yeni ücreti açıldı.', { count: extra.raised }) : '',
      preview: p
        ? {
            minimumWagers: p.minimumWagers,
            minimumGross: p.minimumGross && amountText(p.minimumGross),
            rows: p.rows.map((r) => ({
              ...r,
              unit: `${label(ContractWageTypeOptions, r.wageType)}, ${label(ContractWagePeriodOptions, r.wagePeriod).toLocaleLowerCase('tr')}`,
              oldAmount: trMoney(r.oldAmount),
              // Elle değiştirilen tutar yeniden gösterilir.
              newAmount: (applying && str(ctx.body[`amount_${r.employeeId}`])) || r.newAmount.replace('.', ','),
              chosen: !r.problem && (!applying || posted.includes(r.employeeId)),
            })),
          }
        : null,
      ready: !!p?.rows.some((r) => !r.problem),
      options: {
        method: [
          { value: 'percent', label: __('Yüzde') },
          { value: 'amount', label: __('Tutar (TL, aylık ücrete)') },
        ],
        roundTo: [
          { value: '0', label: __('Yuvarlama') },
          { value: '1', label: __('1 TL’ye yukarı') },
          { value: '10', label: __('10 TL’ye yukarı') },
          { value: '100', label: __('100 TL’ye yukarı') },
          { value: '500', label: __('500 TL’ye yukarı') },
        ],
        department: [...new Set(people.map((x) => x.department).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr')).map((d) => ({ value: d, label: d })),
      },
      links: { action: ctx.url('contracts.apply-raise'), index: ctx.url('contracts.index') },
    },
    extra.failure ? 422 : 200
  )
}
export const raise = (ctx: HttpRequestContext) =>
  raisePage(ctx, { month: shiftMonth(today().slice(0, 7), Number(today().slice(8)) > 15 ? 1 : 0), method: 'percent', value: '', roundTo: '10', department: '', raiseToMinimum: true }, { raised: Number(ctx.query.raised) || 0 })

export async function applyRaise(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const values: RaiseValues = { month: str(b.month).trim(), method: str(b.method), value: str(b.value).trim(), roundTo: str(b.roundTo) || '0', department: str(b.department), raiseToMinimum: flag(b.raiseToMinimum) }
  const rule: WageRaiseRule = { ...values, method: values.method as WageRaiseRule['method'], roundTo: Number(values.roundTo) }
  let preview: WageRaisePreviewDto | undefined
  try {
    preview = await ctx.queries.ask(PreviewWageRaise, rule)
    if (str(b.intent) !== 'apply') return await raisePage(ctx, values, { preview })
    const chosen = list(b.employeeIds)
    if (!chosen.length) return await raisePage(ctx, values, { preview, failure: { message: __('En az bir personel seçin.'), fields: {} } })
    const { raised } = await ctx.commands.dispatch(ApplyWageRaise, { month: values.month, rows: chosen.map((employeeId) => ({ employeeId, amount: str(b[`amount_${employeeId}`]).trim() })) })
    return respond.redirect(`${ctx.url('contracts.raise')}?raised=${raised}`)
  } catch (error) {
    return raisePage(ctx, values, { ...(preview ? { preview } : {}), failure: formFailure(error) })
  }
}

// --- Ücret listesi aktarma ----------------------------------------------------------------------

interface ImportValues {
  content: string
  validFrom: string
}
function importPage(ctx: HttpRequestContext, values: ImportValues, extra: { failure?: FormFailure; preview?: WageImportPreviewDto; imported?: number } = {}): HttpResponse {
  const p = extra.preview
  return respond.view(
    'payroll::contracts/import',
    {
      values,
      failure: extra.failure ?? null,
      saved: extra.imported ? __('{count} kişinin ücreti aktarıldı.', { count: extra.imported }) : '',
      ready: !!p && !p.problem && !p.problemCount,
      preview: p
        ? {
            ...p,
            rows: [...p.rows]
              .sort((a, b) => Number(!a.problem) - Number(!b.problem))
              .map((r) => ({ ...r, validFrom: r.validFrom && dateText(r.validFrom), amount: r.amount ? trMoney(r.amount) : __('Asgari ücret'), unit: `${label(ContractWageTypeOptions, r.wageType)}, ${label(ContractWagePeriodOptions, r.wagePeriod).toLocaleLowerCase('tr')}`, openingTaxBase: r.openingTaxBase && trMoney(r.openingTaxBase) })),
          }
        : null,
      links: { action: ctx.url('contracts.run-import'), index: ctx.url('contracts.index') },
    },
    extra.failure ? 422 : 200
  )
}
export const importForm = async (ctx: HttpRequestContext) => importPage(ctx, { content: '', validFrom: `${today().slice(0, 7)}-01` }, { imported: Number(ctx.query.imported) || 0 })

export async function runImport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { content, failure } = pastedContent(ctx)
  const values: ImportValues = { content, validFrom: str(ctx.body.validFrom) }
  if (failure) return importPage(ctx, values, { failure })
  try {
    if (str(ctx.body.intent) === 'import') {
      const { imported } = await ctx.commands.dispatch(ImportWages, values)
      return respond.redirect(`${ctx.url('contracts.import')}?imported=${imported}`)
    }
    return importPage(ctx, values, { preview: await ctx.queries.ask(PreviewWageImport, values) })
  } catch (error) {
    return importPage(ctx, values, { failure: formFailure(error) })
  }
}

// --- Ücret hesaplayıcı --------------------------------------------------------------------------

export async function calculator(ctx: HttpRequestContext): Promise<HttpResponse> {
  const q = ctx.query
  const values = { month: str(q.month) || today().slice(0, 7), wageType: str(q.wageType) || 'gross', amount: str(q.amount).trim(), sgkStatus: str(q.sgkStatus) || 'normal', incentiveId: str(q.incentiveId), disabilityDegree: str(q.disabilityDegree), openingTaxBase: str(q.openingTaxBase).trim() }
  const incentives = (await ctx.can('payroll.incentive.read')) ? (await ctx.queries.ask(ListIncentives, {})).filter((i) => i.isActive) : []
  let rows: readonly WageSimulationRowDto[] = []
  let failure: FormFailure | null = null
  if (values.amount)
    try {
      rows = await ctx.queries.ask(SimulateWage, values as WageSimulationInput)
    } catch (error) {
      failure = formFailure(error)
    }
  const keys = ['gross', 'sgk', 'incomeTax', 'stampTax', 'net', 'employerCost'] as const
  return respond.view(
    'payroll::contracts/calculator',
    {
      values,
      failure,
      rows: rows.map((r) => [dateText(r.month), ...keys.map((k) => trMoney(r[k]))]),
      first: rows[0] ? { gross: trMoney(rows[0].gross), net: trMoney(rows[0].net), cost: trMoney(rows[0].employerCost) } : null,
      options: {
        wageType: ContractWageTypeOptions,
        sgkStatus: ContractSgkStatusOptions,
        disabilityDegree: ContractDisabilityDegreeOptions,
        incentiveId: incentives.map((i) => ({ value: i.id, label: `${i.code} ${i.name}` })),
      },
      links: { action: ctx.url('calculator.show'), index: ctx.url('contracts.index') },
    },
    failure ? 422 : 200
  )
}
