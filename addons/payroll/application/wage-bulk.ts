/**
 * Toplu ücret işleri (ADR-0085): zam ve ücret listesinin aktarılması. Her kişiye modülün kendi komutuyla yeni ücret
 * tanımı açılır; eski tanım geçmişte kalır. Bir kişi reddedilirse hiçbiri yazılmaz.
 */
import { ValidationError, __, dateText, sourceText, type Money } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandBus, type CommandHandlerRegistration, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ApplyWageRaise,
  CreateContract,
  ImportWages,
  PreviewWageImport,
  PreviewWageRaise,
  type ContractDisabilityDegree,
  type ContractInput,
  type ContractSgkStatus,
  type ContractWagePeriod,
  type ContractWageType,
  type WageImportInput,
  type WageImportPreviewDto,
  type WageRaisePreviewDto,
  type WageRaiseRowDto,
  type WageRaiseRule,
} from '../contracts/index.ts'
import { addDays, MONTH, monthStart } from '../domain/calendar.ts'
import { tl, type Legal } from '../domain/legal.ts'
import { raisedWage } from '../domain/monthly-work.ts'
import { minimumTaxBase, MONTH_DAYS } from '../domain/slip.ts'
import type { ContractRow } from './contract.ts'
import type { Ctx, PayrollDeps } from './deps.ts'
import { fold, personColumn, personFinder, readAmount, readDate, readTable } from './entry-table.ts'
import { legalReader } from './legal-values.ts'
import { loadSettings, SETTINGS_DEFAULTS } from './settings.ts'
import { monthPeople, requireAllPeople } from './timesheet-fill.ts'
import { contractAt } from './year-base.ts'

const BULK = { permission: 'payroll.contract.bulk' } as const
const MAX_ROWS = 2000
const DATE = /^\d{4}-\d{2}-\d{2}$/
const AMOUNT = /^\d{1,13}([.,]\d{1,2})?$/

/** Ücret biriminin yasal alt sınırı; parametre eksikse ya da çırakta undefined. Kuruş yukarı yuvarlanır. */
function floorOf(c: Pick<ContractRow, 'wage_type' | 'wage_period' | 'sgk_status'>, legal: Legal, monthlyHours: number): Money | undefined {
  if (c.sgk_status === 'trainee' || legal.missing(['asgari_ucret_brut', 'sgk_isci_orani', 'issizlik_isci']).length) return undefined
  const monthly = c.wage_type === 'net' ? minimumTaxBase(legal) : legal.money('asgari_ucret_brut')
  return tl('0.01').multiply(Math.ceil(monthly.amount / (c.wage_period === 'daily' ? MONTH_DAYS : c.wage_period === 'hourly' ? monthlyHours : 1)))
}
export function isBelowMinimum(c: ContractRow, legal: Legal, monthlyHours: number = SETTINGS_DEFAULTS.monthlyHours): boolean {
  const floor = c.is_minimum_wage ? undefined : floorOf(c, legal, monthlyHours)
  return !!floor && tl(c.amount).compare(floor) < 0
}

/** Bordrosu hesaplanmış aya ya da sonraki tanımın önüne yeni ücret yazılmaz; neden denetimde söylenir. */
async function startProblems({ t }: PayrollDeps): Promise<(employeeId: string, validFrom: string) => string> {
  const contracts = await t.contracts.find()
  const last = new Map<string, string>()
  for (const s of await t.slips.find()) if (s.month > (last.get(s.employee_id) ?? '')) last.set(s.employee_id, s.month)
  return (employeeId, validFrom) => {
    const own = contracts.filter((c) => c.employee_id === employeeId)
    const month = last.get(employeeId)
    if (month && month >= validFrom.slice(0, 7)) return __('{month} bordrosu hesaplanmış; farkı fark bordrosuyla ödeyin', { month: dateText(month) })
    const later = own.find((c) => c.valid_from >= validFrom)
    if (later) return __('{date} başlangıçlı ücret tanımı var', { date: dateText(later.valid_from) })
    return own.length && !validFrom.endsWith('-01') ? __('ücret değişikliği ayın ilk günü başlar') : ''
  }
}

export function wageBulkHandlers(deps: PayrollDeps, commands: () => CommandBus) {
  const { t } = deps
  /** Reddedilen kaydın kime ait olduğu söylenir. */
  async function create(name: string, input: ContractInput): Promise<void> {
    try {
      await commands().dispatch(CreateContract, input)
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error
      throw new ValidationError(__('{name}: {message}', { name, message: error.issues[0]?.message ?? error.message }), [])
    }
  }

  const previewRaise: QueryHandlerRegistration<WageRaiseRule, WageRaisePreviewDto> = {
    query: PreviewWageRaise,
    access: BULK,
    validate(raw) {
      const r = new InputReader(raw)
      const method = (r.text('method', { required: true, pattern: /^(percent|amount)$/, patternMessage: __('listeden bir değer seçin') }) ?? 'percent') as WageRaiseRule['method']
      const value = {
        month: r.text('month', { required: true, pattern: MONTH, patternMessage: __('YYYY-AA biçiminde olmalı') }) ?? '',
        method,
        value: (r.text('value', { required: true, max: 20, pattern: AMOUNT, patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı sayı') }) ?? '0').replace(',', '.'),
        roundTo: r.int('roundTo', { min: 0, max: 1000 }) ?? 0,
        department: r.text('department', { max: 200 }) ?? '',
        raiseToMinimum: r.bool('raiseToMinimum') ?? false,
      }
      if (method === 'percent' && Number(value.value) > 1000) r.issues.push({ path: 'value', message: __('yüzde 1000’i aşamaz') })
      r.done()
      return value
    },
    async handle(rule, ctx) {
      await requireAllPeople(ctx)
      const from = monthStart(rule.month)
      const legal = (await legalReader(t))(from)
      const { monthlyHours } = await loadSettings(t.settings)
      const contracts = await t.contracts.find()
      const problem = await startProblems(deps)
      let minimumWagers = 0
      const rows: WageRaiseRowDto[] = []
      for (const p of await monthPeople(deps, rule.month)) {
        if (rule.department && p.department !== rule.department) continue
        const c = contractAt(contracts, p.employeeId, from)
        // Ay içinde işe giren zaten yeni ücretle başlar.
        if (!c) continue
        if (c.is_minimum_wage) {
          minimumWagers++
          continue
        }
        const floor = floorOf(c, legal, monthlyHours)
        const old = tl(c.amount)
        const fixed = rule.method === 'amount' && c.wage_period !== 'monthly'
        const next = fixed ? old : raisedWage(old, rule, rule.raiseToMinimum ? floor : undefined)
        rows.push({
          employeeId: p.employeeId,
          number: p.number,
          name: p.name,
          department: p.department,
          wageType: c.wage_type as ContractWageType,
          wagePeriod: c.wage_period as ContractWagePeriod,
          oldAmount: old.toDecimalString(),
          newAmount: next.toDecimalString(),
          belowMinimum: !!floor && next.compare(floor) < 0,
          problem: problem(p.employeeId, from) || (fixed ? __('tutar olarak zam yalnızca aylık ücrette yapılır') : ''),
        })
      }
      return { rows, minimumWagers, minimumGross: legal.missing(['asgari_ucret_brut']).length ? '' : legal.money('asgari_ucret_brut').toDecimalString() }
    },
  }

  interface Raise {
    readonly month: string
    readonly rows: ReadonlyArray<{ readonly employeeId: string; readonly amount: string }>
  }
  const raise: CommandHandlerRegistration<Raise, { raised: number }> = {
    command: ApplyWageRaise,
    access: BULK,
    validate(raw) {
      const r = new InputReader(raw)
      const month = r.text('month', { required: true, pattern: MONTH, patternMessage: __('YYYY-AA biçiminde olmalı') }) ?? ''
      const given = (raw as { rows?: unknown } | null)?.rows
      const rows = (Array.isArray(given) ? given.slice(0, MAX_ROWS) : []).map((row: unknown) => {
        const x = new InputReader(row)
        const employeeId = x.text('employeeId', { required: true, pattern: ID }) ?? ''
        const amount = (x.text('amount', { required: true, max: 20, pattern: AMOUNT, patternMessage: __('binlik ayırıcı olmadan, en çok 2 ondalıklı tutar') }) ?? '').replace(',', '.')
        r.issues.push(...x.issues.map((i) => ({ path: `${i.path}.${employeeId}`, message: i.message })))
        return { employeeId, amount }
      })
      if (!rows.length) r.issues.push({ path: 'rows', message: __('en az bir personel seçin') })
      r.done()
      return { month, rows }
    },
    async handle(x, ctx) {
      await requireAllPeople(ctx)
      const from = monthStart(x.month)
      const contracts = await t.contracts.find()
      const problem = await startProblems(deps)
      for (const { employeeId, amount } of x.rows) {
        const name = await deps.s.employeeName(employeeId)
        const c = contractAt(contracts, employeeId, from)
        if (!c || c.is_minimum_wage) throw new ValidationError(__('{name}: zam yapılacak ücret tanımı yok.', { name }), [])
        const why = problem(employeeId, from)
        if (why) throw new ValidationError(__('{name}: {message}', { name, message: why }), [])
        if (tl(amount).isZero()) throw new ValidationError(__('{name}: {message}', { name, message: __('sıfırdan büyük olmalı') }), [])
        const custom = await ctx.customFields.values('payroll.contract', c.id)
        await create(name, {
          employeeId,
          validFrom: from,
          isMinimumWage: false,
          wageType: c.wage_type as ContractWageType,
          wagePeriod: c.wage_period as ContractWagePeriod,
          amount: tl(amount).toDecimalString(),
          sgkStatus: c.sgk_status as ContractSgkStatus,
          ...(c.incentive_id ? { incentiveId: c.incentive_id } : {}),
          ...(c.disability_degree ? { disabilityDegree: c.disability_degree as ContractDisabilityDegree } : {}),
          ...(c.bes_rate ? { besRate: c.bes_rate } : {}),
          notes: sourceText('Toplu zam: önceki ücret {old}', { old: c.amount ?? '' }),
          ...(Object.keys(custom).length ? { custom } : {}),
        })
      }
      return { raised: x.rows.length }
    },
  }

  // --- Ücret listesinin aktarılması ---------------------------------------------------------------

  const COLUMNS: ReadonlyArray<readonly [string, RegExp]> = [
    ['amount', /^(ucret|maas|tutar|(brut|net) (ucret|maas))$/],
    ['type', /^(ucret )?turu?$|^brut net$/],
    ['period', /^(donem|ucret donemi|odeme sekli)$/],
    ['from', /^(gecerlilik|baslangic)( tarihi)?$/],
    ['opening', /^(devreden|onceki|kumulatif) (vergi )?matrah(i)?$/],
    ['status', /^(sgk|sigortalilik)( durumu)?$/],
    ['disability', /^engellilik( derecesi)?$/],
    ['bes', /^bes( orani| yuzdesi)?$/],
    ['incentive', /^(sgk )?tesvik(i)?( kodu)?$/],
  ]
  const TYPES: Readonly<Record<string, ContractWageType>> = { brut: 'gross', net: 'net' }
  const PERIODS: Readonly<Record<string, ContractWagePeriod>> = { aylik: 'monthly', gunluk: 'daily', saatlik: 'hourly' }
  const STATUSES: Readonly<Record<string, ContractSgkStatus>> = { normal: 'normal', '4 a': 'normal', '4a': 'normal', emekli: 'retired', sgdp: 'retired', stajyer: 'trainee', cirak: 'trainee' }

  interface Plan {
    readonly line: number
    readonly name: string
    readonly input: ContractInput
    readonly problem: string
  }
  async function plan(x: WageImportInput, ctx: Ctx): Promise<{ problem: string; ignored: readonly string[]; plans: readonly Plan[] }> {
    await requireAllPeople(ctx)
    const header = fold(x.content.trim().split(/\r?\n/)[0] ?? '')
    const table = readTable(x.content, (h) => personColumn(h) ?? COLUMNS.find(([, re]) => re.test(h))?.[0])
    const none = { ignored: table.ignored, plans: [] }
    if (!table.rows.length) return { ...none, problem: __('Tabloda satır yok. Başlık satırıyla birlikte yapıştırın.') }
    if (!table.columns.has('number') && !table.columns.has('name')) return { ...none, problem: __('Personel no ya da ad soyad sütunu bulunamadı.') }
    if (!table.columns.has('amount')) return { ...none, problem: __('"Ücret" sütunu bulunamadı.') }
    if (table.rows.length > MAX_ROWS) return { ...none, problem: __('Bir seferde en çok {max} satır aktarılır.', { max: MAX_ROWS }) }
    // Başlığı "Net ücret" olan liste nettir; tür sütunu varsa o geçerlidir.
    const usual: ContractWageType = /\bnet (ucret|maas)\b/.test(header) ? 'net' : 'gross'
    const today = localDate(ctx.now())
    const people = await deps.s.people(x.validFrom < today ? x.validFrom : today, addDays(x.validFrom > today ? x.validFrom : today, 366))
    const find = personFinder(people)
    const incentives = (await t.incentives.find({ is_active: 1 })).map((i) => [fold(i.code), i.id] as const)
    const startProblem = await startProblems(deps)
    const plans = table.rows.map((row): Plan => {
      const { person, problem } = find(row)
      const issues = problem ? [problem] : []
      const cell = (key: string) => row.cells.get(key) ?? ''
      const wrong = (column: string, key: string) => issues.push(__('{column} okunamadı: "{value}"', { column, value: cell(key) }))
      const pick = <T>(map: Readonly<Record<string, T>>, key: string, column: string, usually: T): T => {
        if (!cell(key)) return usually
        const found = Object.entries(map).find(([k]) => fold(cell(key)).startsWith(k))?.[1]
        if (found === undefined) wrong(column, key)
        return found ?? usually
      }
      const isMinimumWage = /^asgari/.test(fold(cell('amount')))
      const amount = isMinimumWage ? '' : readAmount(cell('amount'))
      if (!cell('amount')) issues.push(__('ücret yazılmamış'))
      else if (amount === undefined || (!isMinimumWage && tl(amount).isZero())) wrong(__('Ücret'), 'amount')
      const validFrom = cell('from') ? readDate(cell('from')) : x.validFrom
      if (!validFrom) wrong(__('Başlangıç'), 'from')
      const opening = cell('opening') ? readAmount(cell('opening')) : ''
      if (opening === undefined) wrong(__('Devreden matrah'), 'opening')
      const bes = cell('bes') ? readAmount(cell('bes').replace('%', '')) : ''
      if (bes === undefined || Number(bes) > 100) wrong(__('BES oranı'), 'bes')
      const degree = cell('disability') ? /^[123]/.exec(cell('disability'))?.[0] : ''
      if (degree === undefined) wrong(__('Engellilik derecesi'), 'disability')
      const incentive = cell('incentive') ? incentives.find(([code]) => code === fold(cell('incentive')))?.[1] : ''
      if (incentive === undefined) issues.push(__('"{code}" teşviki kayıtlı değil', { code: cell('incentive') }))
      const wageType = isMinimumWage ? 'gross' : pick(TYPES, 'type', __('Tür'), usual)
      const wagePeriod = isMinimumWage ? 'monthly' : pick(PERIODS, 'period', __('Dönem'), 'monthly')
      const sgkStatus = pick(STATUSES, 'status', __('SGK durumu'), 'normal')
      if (person && validFrom) {
        const why = startProblem(person.employeeId, validFrom)
        if (why) issues.push(why)
      }
      return {
        line: row.line,
        name: person?.name ?? (cell('name') || cell('number')),
        problem: issues.join('; '),
        input: {
          employeeId: person?.employeeId ?? '',
          validFrom: validFrom ?? '',
          isMinimumWage,
          wageType,
          wagePeriod,
          ...(amount ? { amount } : {}),
          sgkStatus,
          ...(incentive ? { incentiveId: incentive } : {}),
          ...(degree ? { disabilityDegree: degree as ContractDisabilityDegree } : {}),
          ...(bes ? { besRate: bes } : {}),
          ...(opening ? { openingTaxBase: opening } : {}),
          notes: sourceText('Listeden aktarıldı'),
        },
      }
    })
    return { problem: '', ignored: table.ignored, plans }
  }
  const validate = (raw: unknown): WageImportInput => {
    const r = new InputReader(raw)
    const value = { content: r.text('content', { required: true, max: 1_000_000 }) ?? '', validFrom: r.text('validFrom', { required: true, pattern: DATE, patternMessage: __('YYYY-AA-GG biçiminde tarih') }) ?? '' }
    r.done()
    return value
  }
  const previewImport: QueryHandlerRegistration<WageImportInput, WageImportPreviewDto> = {
    query: PreviewWageImport,
    access: BULK,
    validate,
    async handle(input, ctx) {
      const p = await plan(input, ctx)
      return {
        problem: p.problem,
        ignored: p.ignored,
        problemCount: p.plans.filter((x) => x.problem).length,
        rows: p.plans.map(({ line, name, problem, input: i }) => ({ line, name, problem, validFrom: i.validFrom, amount: i.amount ?? '', wageType: i.wageType, wagePeriod: i.wagePeriod, openingTaxBase: i.openingTaxBase ?? '' })),
      }
    },
  }
  const runImport: CommandHandlerRegistration<WageImportInput, { imported: number }> = {
    command: ImportWages,
    access: BULK,
    validate,
    async handle(input, ctx) {
      const p = await plan(input, ctx)
      const bad = p.plans.filter((x) => x.problem).length
      if (p.problem) throw new ValidationError(p.problem, [])
      if (bad) throw new ValidationError(__('{count} satırda sorun var; düzeltip yeniden denetleyin.', { count: bad }), [])
      for (const x of p.plans) await create(x.name, x.input)
      return { imported: p.plans.length }
    },
  }
  return { queries: [previewRaise, previewImport], commands: [raise, runImport] }
}
