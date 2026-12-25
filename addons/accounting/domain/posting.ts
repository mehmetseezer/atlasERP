/**
 * Kaynak belgeden fiş taslağı (Modül Kitapçığı accounting, iş kuralı 5): her satırın tarafı, hesap rolü ve
 * tutarı. Hesap, kurallardan sonra bulunur. Saf TypeScript: I/O yok.
 */
import { DomainError, Money, convertMoney } from '@atlas/kernel'
import { LOCAL_CURRENCY } from './entry.ts'
import type { AccountRole } from './mapping.ts'

export type Side = 'debit' | 'credit'
const flip = (side: Side): Side => (side === 'debit' ? 'credit' : 'debit')

export interface DraftLine {
  readonly role: AccountRole
  readonly side: Side
  /** Belge para birimi */
  readonly amount: Money
  /** Belgenin yerel tutarı; kuruş farkı bu satıra yazılmaz */
  readonly local?: Money
  readonly variantId?: string | null
  readonly taxId?: string
  readonly cashboxId?: string | null
  readonly bankAccountId?: string | null
  readonly costCenterId?: string
  /** Satırın carisi belgeninkinden farklı olabiliyorsa (çek/senet bordrosu) */
  readonly partnerId?: string
  /** Satırın kuru belgeninkinden farklıysa */
  readonly rate?: string
  /** Satır açıklamasına eklenen bilgi (evrakın numarası ve vadesi) */
  readonly note?: string
}

export type InvoiceType = 'sale' | 'purchase' | 'sale_return' | 'purchase_return'
const INVOICE_TYPES: readonly string[] = ['sale', 'purchase', 'sale_return', 'purchase_return']
export const isInvoiceType = (type: string): type is InvoiceType => INVOICE_TYPES.includes(type)

export interface InvoiceSource {
  readonly type: InvoiceType
  readonly currencyCode: string
  readonly totals: { readonly payable: string; readonly payableLocal: string }
  readonly lines: ReadonlyArray<{
    readonly accountRole: string
    readonly variantId: string | null
    readonly netAmount: string
    readonly taxAmount: string
  }>
  readonly taxes: ReadonlyArray<{
    readonly taxId: string
    readonly type: string
    readonly amount: string
    readonly withheldAmount: string
  }>
}

const LINE_ROLES: Record<'sale' | 'purchase', Record<string, AccountRole>> = {
  sale: { goods: 'sales_goods', service: 'sales_service', expense: 'sales_expense', asset: 'sales_asset' },
  purchase: { goods: 'purchase_goods', service: 'purchase_service', expense: 'purchase_expense', asset: 'purchase_asset' },
}

/**
 * Satış: 120 / 600, 391. Alış: 153, 191 / 320. İadeler ters taraftır; satış iadesinin matrahı 610'a yazılır.
 * Tevkif edilen KDV satışta alacak (136), alışta borçtur (360). `foreign`: cari yurt dışındadır; KDV
 * hesaplanmayan satırı yurt dışı satıştır (601).
 */
export function invoiceLines(doc: InvoiceSource, foreign: boolean): DraftLine[] {
  const money = (text: string) => Money.parse(text, doc.currencyCode)
  const sale = doc.type === 'sale' || doc.type === 'sale_return'
  const returning = doc.type === 'sale_return' || doc.type === 'purchase_return'
  const partnerSide: Side = sale !== returning ? 'debit' : 'credit'
  const other = flip(partnerSide)
  const out: DraftLine[] = [
    {
      role: sale ? 'customer' : 'supplier',
      side: partnerSide,
      amount: money(doc.totals.payable),
      local: Money.parse(doc.totals.payableLocal, LOCAL_CURRENCY),
    },
  ]
  for (const l of doc.lines) {
    let role = LINE_ROLES[sale ? 'sale' : 'purchase'][l.accountRole]
    if (!role) throw new DomainError(`bilinmeyen hesap rolü: ${l.accountRole}`)
    if (sale && l.accountRole !== 'asset') {
      if (returning) role = 'sales_return'
      else if (foreign && l.accountRole !== 'expense' && money(l.taxAmount).isZero()) role = 'sales_export'
    }
    out.push({ role, side: other, amount: money(l.netAmount), variantId: l.variantId })
  }
  for (const t of doc.taxes) {
    const deducted = t.type === 'income_withholding'
    const vat = t.type === 'vat'
    if (!deducted) {
      const role: AccountRole = vat
        ? sale
          ? 'vat_output'
          : 'vat_input'
        : sale
          ? 'other_tax_sale'
          : 'other_tax_purchase'
      out.push({ role, side: other, amount: money(t.amount), taxId: t.taxId })
    }
    const role: AccountRole = deducted
      ? sale
        ? 'income_tax_sale'
        : 'income_tax_purchase'
      : sale
        ? 'vat_withheld_sale'
        : 'vat_withheld_purchase'
    out.push({ role, side: partnerSide, amount: money(t.withheldAmount), taxId: t.taxId })
  }
  return out.filter((l) => !l.amount.isZero())
}

export interface MoneySource {
  readonly currencyCode: string
  readonly amount: string
  readonly amountLocal: string
}
type Place = { readonly cashboxId: string | null; readonly bankAccountId: string | null }

const amounts = (doc: MoneySource) => ({
  amount: Money.parse(doc.amount, doc.currencyCode),
  local: Money.parse(doc.amountLocal, LOCAL_CURRENCY),
})

/** Tahsilat: kasa ya da banka / alıcı. Ödeme: satıcı / kasa ya da banka. */
export function paymentLines(
  doc: MoneySource & Place & { readonly direction: 'in' | 'out'; readonly method: string; readonly bankAccountType?: string },
  partnerRoles: readonly string[]
): DraftLine[] {
  const incoming = doc.direction === 'in'
  // Yalnızca tedarikçi olan cariden tahsilat (para iadesi) satıcı hesabına, tersi alıcı hesabına yazılır.
  const [usual, reverse] = incoming ? (['customer', 'supplier'] as const) : (['supplier', 'customer'] as const)
  const partner = partnerRoles.includes(reverse) && !partnerRoles.includes(usual) ? reverse : usual
  // Müşteriye kart iadesi de POS alacağından düşer.
  const card: AccountRole = incoming || doc.bankAccountType === 'pos' ? 'pos' : 'credit_card'
  const account: AccountRole = doc.method === 'cash' ? 'cash' : doc.method !== 'credit_card' ? 'bank' : card
  const side: Side = incoming ? 'debit' : 'credit'
  return [
    { role: account, side, ...amounts(doc), cashboxId: doc.cashboxId, bankAccountId: doc.bankAccountId },
    { role: partner, side: flip(side), ...amounts(doc) },
  ]
}

const BANK_ROLES: Record<string, AccountRole> = { pos: 'pos', credit_card: 'credit_card', loan: 'loan' }
const placeRole = (place: Place, bankType: string): AccountRole =>
  place.cashboxId ? 'cash' : (BANK_ROLES[bankType] ?? 'bank')

/** Kasa ve banka fişi: hesap / karşı hesap. Virman: hedef hesap / kaynak hesap. */
export function cashEntryLines(
  doc: MoneySource &
    Place & {
      readonly type: 'in' | 'out' | 'transfer'
      readonly bankAccountType: string
      readonly targetCashboxId: string | null
      readonly targetBankAccountId: string | null
      readonly targetBankAccountType: string
    }
): DraftLine[] {
  const own: DraftLine = {
    role: placeRole(doc, doc.bankAccountType),
    side: doc.type === 'in' ? 'debit' : 'credit',
    ...amounts(doc),
    cashboxId: doc.cashboxId,
    bankAccountId: doc.bankAccountId,
  }
  if (doc.type === 'in') return [own, { role: 'cash_entry_in', side: 'credit', ...amounts(doc) }]
  if (doc.type === 'out') return [{ role: 'cash_entry_out', side: 'debit', ...amounts(doc) }, own]
  const target = { cashboxId: doc.targetCashboxId, bankAccountId: doc.targetBankAccountId }
  return [{ role: placeRole(target, doc.targetBankAccountType), side: 'debit', ...amounts(doc), ...target }, own]
}

export interface InstrumentSource extends Place {
  readonly direction: 'received' | 'issued'
  readonly kind: 'cheque' | 'note'
  readonly currencyCode: string
  readonly instruments: ReadonlyArray<{
    readonly serialNo: string
    readonly dueDate: string
    readonly fromState: string
    readonly toState: string
    readonly partnerId: string
    readonly endorsedToPartnerId: string | null
    readonly rate: string
    readonly amount: string
    readonly amountLocal: string
  }>
}

const INSTRUMENT_ROLES: Record<InstrumentSource['kind'], Record<string, AccountRole>> = {
  cheque: {
    portfolio: 'cheque_portfolio',
    bank_collection: 'cheque_collection',
    bank_guarantee: 'cheque_guarantee',
    issued: 'cheque_issued',
  },
  note: {
    portfolio: 'note_portfolio',
    bank_collection: 'note_collection',
    bank_guarantee: 'note_guarantee',
    issued: 'note_issued',
  },
}
/** Evrakın değeri bu durumlarda carinin hesabındadır. */
const WITH_PARTNER: readonly string[] = ['draft', 'bounced', 'returned']

/**
 * Çek/senet bordrosu: her evrakın değeri eski durumunun hesabından yeni durumunun hesabına geçer (ADR-0021,
 * "Değerin yeri"). Alınan evrakta yeni yer borç, eski yer alacaktır; verilen evrakta tersi. Hesap değişmeyen
 * evrak satır üretmez.
 */
export function instrumentLines(
  doc: InstrumentSource,
  partnerRoles: (partnerId: string) => readonly string[]
): DraftLine[] {
  const received = doc.direction === 'received'
  const partnerLine = (id: string, usual: 'customer' | 'supplier') => {
    const reverse = usual === 'customer' ? 'supplier' : 'customer'
    const roles = partnerRoles(id)
    return { role: roles.includes(reverse) && !roles.includes(usual) ? reverse : usual, partnerId: id } as const
  }
  return doc.instruments.flatMap((i) => {
    const seat = (state: string): Pick<DraftLine, 'role' | 'partnerId' | 'cashboxId' | 'bankAccountId'> => {
      if (WITH_PARTNER.includes(state)) return partnerLine(i.partnerId, received ? 'customer' : 'supplier')
      if (state === 'endorsed' && i.endorsedToPartnerId) return partnerLine(i.endorsedToPartnerId, 'supplier')
      if (state === 'paid')
        return doc.cashboxId
          ? { role: 'cash', cashboxId: doc.cashboxId }
          : { role: 'bank', bankAccountId: doc.bankAccountId }
      const role = INSTRUMENT_ROLES[doc.kind][state]
      if (!role) throw new DomainError(`bilinmeyen evrak durumu: ${state}`)
      return { role, partnerId: i.partnerId }
    }
    const [from, to] = [seat(i.fromState), seat(i.toState)]
    if (from.role === to.role && from.partnerId === to.partnerId) return []
    const common = {
      ...amounts({ ...i, currencyCode: doc.currencyCode }),
      rate: i.rate,
      note: `${i.serialNo} · vade ${i.dueDate.split('-').reverse().join('.')}`,
    }
    const [debit, credit] = received ? [to, from] : [from, to]
    return [
      { ...debit, side: 'debit' as const, ...common },
      { ...credit, side: 'credit' as const, ...common },
    ]
  })
}

export interface PayrollSource {
  /** Masraf merkezi bazında toplamlar (TL); vergiler istisna düşülmüş, `sgkEmployer` teşvik düşülmemiş tutardır. */
  readonly costCenters: ReadonlyArray<{
    readonly costCenter: string
    readonly gross: string
    readonly sgkEmployee: string
    readonly unemploymentEmployee: string
    readonly incomeTax: string
    readonly stampTax: string
    readonly deductions: string
    readonly payable: string
    readonly sgkEmployer: string
    readonly unemploymentEmployer: string
    readonly incentive: string
    readonly deductionLines?: ReadonlyArray<{ readonly account: string; readonly amount: string }>
  }>
}
export type CostCenterType = 'production' | 'service' | 'admin' | 'sales'

const DEDUCTION_ROLES: Record<string, AccountRole> = {
  advance: 'payroll_advance',
  garnishment: 'payroll_garnishment',
  pension: 'payroll_pension',
  union: 'payroll_union',
  insurance: 'payroll_insurance',
  receivable: 'payroll_receivable',
  other: 'payroll_deduction',
}

/**
 * Bordro: brüt ve işveren payları masraf merkezinin giderine borç; net ücret (335), vergiler (360), primler (361) ve
 * kesintiler alacak. SGK teşviki borcu azaltır ve gelir yazılır (ADR-0032). Merkezi boş personel yönetim gideridir.
 */
export function payrollLines(
  doc: PayrollSource,
  centerOf: (code: string) => { readonly id: string; readonly type: CostCenterType } | undefined
): DraftLine[] {
  const money = (text: string) => Money.parse(text, LOCAL_CURRENCY)
  return doc.costCenters
    .flatMap((c): DraftLine[] => {
      const center = centerOf(c.costCenter)
      const credit = (role: AccountRole, amount: Money): DraftLine => ({ role, side: 'credit', amount })
      const incentive = money(c.incentive)
      return [
        {
          role: `payroll_cost_${center?.type ?? 'admin'}`,
          side: 'debit',
          amount: money(c.gross).add(money(c.sgkEmployer)).add(money(c.unemploymentEmployer)),
          ...(center ? { costCenterId: center.id } : {}),
        },
        credit('payroll_net', money(c.payable)),
        credit('payroll_income_tax', money(c.incomeTax)),
        credit('payroll_stamp_tax', money(c.stampTax)),
        credit('payroll_sgk', money(c.sgkEmployee).add(money(c.sgkEmployer)).subtract(incentive)),
        credit('payroll_unemployment', money(c.unemploymentEmployee).add(money(c.unemploymentEmployer))),
        ...(c.deductionLines ?? [{ account: 'other', amount: c.deductions }]).map((d) => {
          const role = DEDUCTION_ROLES[d.account]
          if (!role) throw new DomainError(`bilinmeyen kesinti karşılığı: ${d.account}`)
          return credit(role, money(d.amount))
        }),
        credit('payroll_incentive', incentive),
      ]
    })
    .filter((l) => !l.amount.isZero())
}

export interface LocalLine {
  readonly side: Side
  readonly amount: Money
  readonly local?: Money
}

/**
 * Yerel tutarları verir ve fişi kuruşu kuruşuna dengeler: satırlar ayrı ayrı yuvarlandığı için dövizli
 * belgede kuruş farkı kalabilir; fark, belge toplamı sabit kalacak biçimde en büyük satıra yazılır.
 */
export function toLocal(lines: readonly LocalLine[], rate: string): Money[] {
  const local = lines.map(
    (l) => l.local ?? (l.amount.currency === LOCAL_CURRENCY ? l.amount : convertMoney(l.amount, rate, LOCAL_CURRENCY))
  )
  const diff = lines.reduce(
    (sum, l, i) => (l.side === 'debit' ? sum.add(local[i]!) : sum.subtract(local[i]!)),
    Money.zero(LOCAL_CURRENCY)
  )
  if (diff.isZero()) return local
  let at = -1
  for (const [i, l] of lines.entries()) if (!l.local && (at < 0 || local[i]!.compare(local[at]!) > 0)) at = i
  // Her satırın yuvarlaması en çok yarım kuruştur; daha büyük fark yuvarlama değil, tutarsız belgedir.
  const limit = Money.parse('0.01', LOCAL_CURRENCY).multiply(lines.length)
  if (at < 0 || (diff.isNegative() ? diff.negate() : diff).compare(limit) > 0)
    throw new DomainError(`belge toplamları tutmuyor (fark ${diff.toDecimalString()})`)
  local[at] = lines[at]!.side === 'credit' ? local[at]!.add(diff) : local[at]!.subtract(diff)
  return local
}
