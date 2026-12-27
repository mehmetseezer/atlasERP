/**
 * Bordro satırı hesabı (Modül Kitapçığı payroll, iş kuralları 2-6 ve 9). Tutarlar kuruş hassasiyetindedir, her
 * kesinti ayrı ayrı yarıma yuvarlanır. Saf TypeScript: I/O yok.
 */
import { DomainError, ratio, type Money, type Ratio, __ } from '@atlas/kernel'
import { Legal, max, min, monthlyTax, rate, sum, tl, ZERO, type ParameterCode } from './legal.ts'

export type SgkStatus = 'normal' | 'retired' | 'trainee'
/** Prim ayı 30 gündür (5510 md. 80) */
export const MONTH_DAYS = 30

export interface Contributions {
  readonly employee: Ratio
  readonly employer: Ratio
  readonly unemploymentEmployee: Ratio
  readonly unemploymentEmployer: Ratio
}
const NONE = ratio(0)
const CONTRIBUTIONS: Record<SgkStatus, Partial<Record<keyof Contributions, ParameterCode>>> = {
  normal: { employee: 'sgk_isci_orani', employer: 'sgk_isveren_orani', unemploymentEmployee: 'issizlik_isci', unemploymentEmployer: 'issizlik_isveren' },
  retired: { employee: 'sgdp_isci_orani', employer: 'sgdp_isveren_orani' },
  trainee: { employer: 'cirak_isveren_orani' },
}
const contribution = (legal: Legal, status: SgkStatus, key: keyof Contributions): Ratio => {
  const code = CONTRIBUTIONS[status][key]
  return code ? legal.percent(code) : NONE
}
/** Statünün oranları */
export const contributionCodes = (status: SgkStatus): ParameterCode[] => Object.values(CONTRIBUTIONS[status])
export const contributions = (legal: Legal, status: SgkStatus): Contributions => ({
  employee: contribution(legal, status, 'employee'),
  unemploymentEmployee: contribution(legal, status, 'unemploymentEmployee'),
  employer: contribution(legal, status, 'employer'),
  unemploymentEmployer: contribution(legal, status, 'unemploymentEmployer'),
})

export interface Need {
  readonly status: SgkStatus
  readonly disability: string | null
  readonly meal: boolean
  readonly insurance: boolean
  readonly overtime: boolean
  readonly excess: boolean
  readonly execution: boolean
}
/** Hesabın kullanacağı parametreler; eksikse hesap başlamaz (kabul kriteri 7). */
export function requiredParameters(n: Need): ParameterCode[] {
  return [
    // Asgari ücret istisnası her personelde normal (4/a) oranlarla bulunur.
    'asgari_ucret_brut', 'sgk_tavan_katsayi', 'sgk_isci_orani', 'issizlik_isci', 'gv_dilimleri', 'damga_orani',
    ...contributionCodes(n.status),
    ...(n.status === 'trainee' ? (['cirak_matrah_orani'] as const) : []),
    ...(n.disability ? [`engellilik_${n.disability}` as ParameterCode] : []),
    ...(n.meal ? (['yemek_istisna_sgk', 'yemek_istisna_gv'] as const) : []),
    ...(n.insurance ? (['sigorta_indirim_orani'] as const) : []),
    ...(n.overtime ? (['fazla_mesai_orani'] as const) : []),
    ...(n.excess ? (['fazla_sure_orani'] as const) : []),
    ...(n.execution ? (['icra_azami_oran'] as const) : []),
  ]
}

/** Asgari ücretin gelir vergisi matrahı: brüt − işçi SGK ve işsizlik payı */
export function minimumTaxBase(legal: Legal): Money {
  const gross = legal.money('asgari_ucret_brut')
  return gross.subtract(gross.multiply(legal.percent('sgk_isci_orani'))).subtract(gross.multiply(legal.percent('issizlik_isci')))
}

export interface TaxYear {
  /** Personelin yıl içindeki önceki matrahı */
  readonly prior: Money
  /** Asgari ücretin yılın önceki aylarındaki matrah toplamı */
  readonly minimumPrior: Money
}

export interface Taxes {
  readonly sgkBase: Money
  readonly sgkEmployee: Money
  readonly unemploymentEmployee: Money
  readonly taxBase: Money
  readonly tax: Money
  readonly taxExemption: Money
  readonly stamp: Money
  readonly stampExemption: Money
  readonly sgkEmployer: Money
  readonly unemploymentEmployer: Money
  /** Brüt − yasal kesintiler */
  readonly net: Money
}

export interface TaxInput {
  readonly gross: Money
  /** SGK'ya, gelir vergisine ve damga vergisine tabi tutarlar (günlük istisnalar düşülmüş) */
  readonly sgk: Money
  readonly income: Money
  readonly stamp: Money
  readonly days: number
  readonly status: SgkStatus
  /** Ayın çıkış ödemesinde (izin ücreti) kullanılmış prim matrahı */
  readonly sgkUsed: Money
  /** Engellilik, sendika ve sigorta indirimi toplamı */
  readonly relief: Money
  readonly year: TaxYear
}

const share = (days: number) => ratio(days, MONTH_DAYS)
/** Ayın taban ve tavan prim matrahı, gün oranında (iş kuralı 2) */
export function sgkLimits(legal: Legal, days: number): { floor: Money; ceiling: Money } {
  const floor = legal.money('asgari_ucret_brut').multiply(share(days))
  return { floor, ceiling: floor.multiply(rate(legal.text('sgk_tavan_katsayi'))) }
}

export function assess(legal: Legal, x: TaxInput): Taxes {
  const c = contributions(legal, x.status)
  const limits = sgkLimits(legal, x.days)
  const floor = max(limits.floor.subtract(x.sgkUsed), ZERO)
  const ceiling = max(limits.ceiling.subtract(x.sgkUsed), ZERO)
  const declared = x.status === 'trainee' ? ZERO : min(x.sgk, ceiling)
  const sgkBase = x.status === 'trainee' ? limits.floor.multiply(legal.percent('cirak_matrah_orani')) : max(declared, floor)
  // Taban altında kalan kazancın farkına ait işçi payını işveren öder (5510 md. 82).
  const gap = x.status === 'trainee' ? ZERO : sgkBase.subtract(declared)
  const sgkEmployee = declared.multiply(c.employee)
  const unemploymentEmployee = declared.multiply(c.unemploymentEmployee)
  const taxBase = max(x.income.subtract(sgkEmployee).subtract(unemploymentEmployee).subtract(x.relief), ZERO)
  const tariff = legal.brackets('gv_dilimleri')
  const tax = monthlyTax(x.year.prior, taxBase, tariff)
  const taxExemption = min(tax, monthlyTax(x.year.minimumPrior, minimumTaxBase(legal), tariff))
  const stampRate = rate(legal.text('damga_orani'), 1000)
  const stamp = x.stamp.multiply(stampRate)
  const stampExemption = min(stamp, legal.money('asgari_ucret_brut').multiply(stampRate))
  return {
    sgkBase,
    sgkEmployee,
    unemploymentEmployee,
    taxBase,
    tax,
    taxExemption,
    stamp,
    stampExemption,
    sgkEmployer: sgkBase.multiply(c.employer).add(gap.multiply(c.employee)),
    unemploymentEmployer: sgkBase.multiply(c.unemploymentEmployer).add(gap.multiply(c.unemploymentEmployee)),
    net: x.gross.subtract(sgkEmployee).subtract(unemploymentEmployee).subtract(tax).add(taxExemption).subtract(stamp).add(stampExemption),
  }
}

/**
 * Netten brüte (iş kuralı 5). Brüt bir kuruş artınca net en çok bir kuruş artar; bu yüzden aralık yarılanırken
 * hedefin altında ve üstünde kalan komşu iki brütten üsttekinin neti tam olarak hedeftir.
 */
export function grossUp(target: Money, netOf: (gross: Money) => Money): Money {
  if (target.isZero()) return ZERO
  let low = ZERO
  let high = target
  for (let i = 0; netOf(high).compare(target) < 0; i++) {
    if (i > 40) throw new DomainError(__('Net ücretin brütü bulunamadı; vergi dilimlerini ve oranları denetleyin.'))
    low = high
    high = high.multiply(2)
  }
  while (high.amount - low.amount > 1) {
    const middle = low.add(tl('0.01').multiply(Math.floor((high.amount - low.amount) / 2)))
    if (netOf(middle).compare(target) < 0) low = middle
    else high = middle
  }
  if (!netOf(high).equals(target)) throw new DomainError(__('Netten brüte hesap tutmadı: hedef {toDecimalString}, bulunan {toDecimalString2}.', { toDecimalString: target.toDecimalString(), toDecimalString2: netOf(high).toDecimalString() }))
  return high
}

export interface Earning {
  readonly code: string
  readonly name: string
  readonly itemId: string | null
  readonly sourceId: string | null
  readonly quantity: string | null
  readonly amount: Money
  readonly sgk: boolean
  readonly income: boolean
  readonly stamp: boolean
  readonly meal: boolean
}
export interface Deduction {
  readonly code: string
  readonly name: string
  readonly itemId: string | null
  readonly sourceId: string | null
  readonly amount: Money
  readonly relief: 'union' | 'insurance' | null
}
export interface Garnishment {
  readonly id: string
  readonly kind: 'execution' | 'alimony'
  readonly fileNo: string
  readonly priority: number
  /** İcrada kalan borç, nafakada aylık tutar */
  readonly due: Money
  /** Dosyanın kendi oranı (%); boşsa yasal üst sınır */
  readonly rate: string | null
}
export interface Advance {
  readonly id: string
  readonly number: string
  readonly installment: Money
}
export interface Incentive {
  readonly method: 'points' | 'share'
  readonly rate: string
  readonly base: 'actual' | 'minimum'
}

/** Dönemde ödenen fark bordrosu: primi ait olduğu ayların oranıyla bulunmuştur (retro-pay.ts) */
export interface Retro {
  readonly id: string
  readonly number: string
  readonly gross: Money
  readonly sgkBase: Money
  readonly sgkEmployee: Money
  readonly unemploymentEmployee: Money
  readonly sgkEmployer: Money
  readonly unemploymentEmployer: Money
}

export interface SlipInput {
  /** Prim ve ücret günü (0-30) */
  readonly days: number
  /** Yemek istisnasının uygulandığı fiilen çalışılan gün */
  readonly workedDays: number
  readonly status: SgkStatus
  readonly sgkUsed: Money
  readonly disability: string | null
  readonly wage: { readonly type: 'gross' | 'net'; readonly monthly: Money }
  readonly monthlyHours: number
  readonly overtimeHours: string | null
  readonly excessHours: string | null
  readonly holidayWorkDays: string | null
  readonly earnings: readonly Earning[]
  readonly deductions: readonly Deduction[]
  readonly besRate: string | null
  readonly advances: readonly Advance[]
  readonly garnishments: readonly Garnishment[]
  readonly incentive: Incentive | null
  readonly retro?: readonly Retro[]
  readonly year: TaxYear
  /** Sigorta indiriminin yıllık sınırı ve yıl içinde kullanılan kısmı */
  readonly insurance: { readonly yearlyLimit: Money; readonly used: Money }
}

export interface SlipLine {
  readonly kind: 'earning' | 'deduction'
  readonly code: string
  readonly name: string
  readonly itemId: string | null
  readonly sourceId: string | null
  readonly quantity: string | null
  readonly amount: Money
}
export interface Slip extends Taxes {
  readonly gross: Money
  readonly insuranceRelief: Money
  readonly deductions: Money
  readonly incentiveAmount: Money
  readonly employerCost: Money
  /** Kesintilerden sonra ödenecek */
  readonly payable: Money
  readonly lines: readonly SlipLine[]
}

const WAGE = { itemId: null, sourceId: null, sgk: true, income: true, stamp: true, meal: false } as const

function wageEarnings(legal: Legal, x: SlipInput, disability: Money): Earning[] {
  const paid = x.wage.monthly.multiply(share(x.days))
  const amount =
    x.wage.type === 'gross'
      ? paid
      : grossUp(paid, (gross) => assess(legal, { gross, sgk: gross, income: gross, stamp: gross, days: x.days, status: x.status, sgkUsed: x.sgkUsed, relief: disability, year: x.year }).net)
  // Net ücretlinin saat ve gün ücreti, bulunan brütten hesaplanır.
  const monthly = x.wage.type === 'gross' ? x.wage.monthly : x.days ? amount.multiply(ratio(MONTH_DAYS, x.days)) : ZERO
  const hourly = (hours: string, code: ParameterCode): Money => {
    const [h, r] = [rate(hours), legal.percent(code)]
    return monthly.multiply(ratio(h.numerator * r.numerator, h.denominator * r.denominator * x.monthlyHours))
  }
  const holiday = x.holidayWorkDays ? rate(x.holidayWorkDays, MONTH_DAYS) : null
  return [
    { ...WAGE, code: 'UCRET', name: x.wage.type === 'net' ? __('Ücret (netten brüte)') : __('Ücret'), quantity: String(x.days), amount },
    ...(x.overtimeHours ? [{ ...WAGE, code: 'FAZLAMESAI', name: __('Fazla mesai'), quantity: x.overtimeHours, amount: hourly(x.overtimeHours, 'fazla_mesai_orani') }] : []),
    ...(x.excessHours ? [{ ...WAGE, code: 'FAZLASURE', name: __('Fazla süreli çalışma'), quantity: x.excessHours, amount: hourly(x.excessHours, 'fazla_sure_orani') }] : []),
    ...(holiday ? [{ ...WAGE, code: 'TATIL', name: __('Tatilde çalışma'), quantity: x.holidayWorkDays, amount: monthly.multiply(holiday) }] : []),
  ].filter((e) => !e.amount.isZero())
}

/** İcra ve nafaka (iş kuralı 9): önce nafaka, sonra sıra numarasıyla icralar; icraların toplamı net ücretin yasal oranını aşmaz. */
export function garnish(net: Money, list: readonly Garnishment[], limit: Ratio | null): Array<{ readonly item: Garnishment; readonly amount: Money }> {
  const ordered = [...list].sort((a, b) => a.priority - b.priority)
  let left = max(net, ZERO)
  const alimony = ordered.filter((g) => g.kind === 'alimony').map((item) => {
    const amount = min(item.due, left)
    left = left.subtract(amount)
    return { item, amount }
  })
  let room = limit ? min(max(net, ZERO).multiply(limit), left) : ZERO
  const executions = ordered.filter((g) => g.kind === 'execution').map((item) => {
    const own = item.rate ? min(max(net, ZERO).multiply(rate(item.rate, 100)), room) : room
    const amount = min(item.due, own)
    room = room.subtract(amount)
    return { item, amount }
  })
  return [...alimony, ...executions].filter((g) => !g.amount.isZero())
}

export function calculateSlip(legal: Legal, x: SlipInput): Slip {
  const disability = x.disability ? legal.money(`engellilik_${x.disability}` as ParameterCode) : ZERO
  const retro = x.retro ?? []
  const retroSum = (key: 'sgkBase' | 'sgkEmployee' | 'unemploymentEmployee' | 'sgkEmployer' | 'unemploymentEmployer') => sum(retro.map((r) => r[key]))
  // Farkın primi ayın matrahına girmez; vergisi bu ayda kesilir.
  const differences = retro.map((r): Earning => ({ code: 'FARK', name: __('Ücret farkı {number} (primi ait olduğu aylara)', { number: r.number }), itemId: null, sourceId: r.id, quantity: null, amount: r.gross, sgk: false, income: true, stamp: true, meal: false }))
  const earnings = [...wageEarnings(legal, x, disability), ...x.earnings, ...differences]
  const gross = sum(earnings.map((e) => e.amount))
  const subject = (key: 'sgk' | 'income' | 'stamp', exemption: ParameterCode) => {
    const plain = sum(earnings.filter((e) => e[key] && !e.meal).map((e) => e.amount))
    const taxed = sum(earnings.filter((e) => e[key] && e.meal).map((e) => e.amount))
    return taxed.isZero() ? plain : plain.add(max(taxed.subtract(legal.money(exemption).multiply(x.workedDays)), ZERO))
  }
  const relieved = (kind: 'union' | 'insurance') => sum(x.deductions.filter((d) => d.relief === kind).map((d) => d.amount))
  const premiums = relieved('insurance')
  const insuranceRelief = premiums.isZero()
    ? ZERO
    : min(min(premiums, gross.multiply(legal.percent('sigorta_indirim_orani'))), max(x.insurance.yearlyLimit.subtract(x.insurance.used), ZERO))
  const [retroSgk, retroUnemployment] = [retroSum('sgkEmployee'), retroSum('unemploymentEmployee')]
  const month = assess(legal, {
    gross,
    sgk: subject('sgk', 'yemek_istisna_sgk'),
    income: subject('income', 'yemek_istisna_gv'),
    stamp: subject('stamp', 'yemek_istisna_gv'),
    days: x.days,
    status: x.status,
    sgkUsed: x.sgkUsed,
    relief: disability.add(relieved('union')).add(insuranceRelief).add(retroSgk).add(retroUnemployment),
    year: x.year,
  })
  const taxes: Taxes = {
    ...month,
    sgkEmployee: month.sgkEmployee.add(retroSgk),
    unemploymentEmployee: month.unemploymentEmployee.add(retroUnemployment),
    sgkEmployer: month.sgkEmployer.add(retroSum('sgkEmployer')),
    unemploymentEmployer: month.unemploymentEmployer.add(retroSum('unemploymentEmployer')),
    net: month.net.subtract(retroSgk).subtract(retroUnemployment),
  }

  const lines: SlipLine[] = earnings.map(({ code, name, itemId, sourceId, quantity, amount }) => ({ kind: 'earning', code, name, itemId, sourceId, quantity, amount }))
  let left = taxes.net
  const take = (line: Omit<SlipLine, 'kind' | 'quantity'>) => {
    if (line.amount.isZero()) return
    left = left.subtract(line.amount)
    lines.push({ ...line, kind: 'deduction', quantity: null })
  }
  const limit = x.garnishments.some((g) => g.kind === 'execution') ? legal.percent('icra_azami_oran') : null
  for (const { item, amount } of garnish(taxes.net, x.garnishments, limit))
    take({ code: item.kind === 'alimony' ? 'NAFAKA' : 'ICRA', name: `${item.kind === 'alimony' ? __('Nafaka') : __('İcra')} ${item.fileNo}`, itemId: null, sourceId: item.id, amount })
  for (const d of x.deductions) take(d)
  if (x.besRate) take({ code: 'BES', name: __('Bireysel emeklilik'), itemId: null, sourceId: null, amount: taxes.sgkBase.add(retroSum('sgkBase')).multiply(rate(x.besRate, 100)) })
  if (left.isNegative()) throw new DomainError(__('Kesintiler net ücreti {toDecimalString} TL aşıyor.', { toDecimalString: left.negate().toDecimalString() }))
  // Avans taksiti, kalan ücret kadar kesilir; kesilemeyen kısım sonraki aya kalır.
  for (const a of x.advances) take({ code: 'AVANS', name: __('Avans {number}', { number: a.number }), itemId: null, sourceId: a.id, amount: min(a.installment, left) })

  const incentiveBase = x.incentive?.base === 'minimum' ? min(taxes.sgkBase, sgkLimits(legal, x.days).floor) : taxes.sgkBase
  const incentiveAmount = !x.incentive
    ? ZERO
    : min(
        x.incentive.method === 'points'
          ? incentiveBase.multiply(rate(x.incentive.rate, 100))
          : incentiveBase.multiply(contributions(legal, x.status).employer).multiply(rate(x.incentive.rate, 100)),
        month.sgkEmployer
      )
  return {
    ...taxes,
    gross,
    insuranceRelief,
    lines,
    deductions: taxes.net.subtract(left),
    payable: left,
    incentiveAmount,
    employerCost: gross.add(taxes.sgkEmployer).add(taxes.unemploymentEmployer).subtract(incentiveAmount),
  }
}
