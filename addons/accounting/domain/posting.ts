// i18n:off — fiş açıklaması defter dilinde (Türkçe) kalır
/**
 * Kaynak belgeden fiş taslağı (Modül Kitapçığı accounting, iş kuralı 5): her satırın tarafı, hesap rolü ve
 * tutarı. Hesap, kurallardan sonra bulunur. Saf TypeScript: I/O yok.
 */
import { DomainError, Money, convertMoney } from '@atlas/kernel'
import { LOCAL_CURRENCY } from './entry.ts'
import { isRole, type AccountRole } from './mapping.ts'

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

export type InvoiceType = 'sale' | 'purchase' | 'sale_return' | 'purchase_return' | 'freelance' | 'expense_slip'
const INVOICE_TYPES: readonly string[] = ['sale', 'purchase', 'sale_return', 'purchase_return', 'freelance', 'expense_slip']
export const isInvoiceType = (type: string): type is InvoiceType => INVOICE_TYPES.includes(type)

export interface InvoiceSource {
  readonly type: InvoiceType
  readonly currencyCode: string
  /** Kur farkı faturasında farkın yazıldığı cari hesabı; satırlar 646 ya da 656'ya yazılır */
  readonly partnerRole?: 'customer' | 'supplier'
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
  purchase: { goods: 'purchase_goods', service: 'purchase_service', expense: 'purchase_expense', asset: 'purchase_asset', landed: 'stock_landed_cost', service_cost: 'purchase_service_cost' },
}

/**
 * Satış: 120 / 600, 391. Alış: 153, 191 / 320. İadeler ters taraftır; satış iadesinin matrahı 610'a yazılır.
 * Serbest meslek makbuzu ve gider pusulası alış gibidir; gelir vergisi stopajı 360'a alacak yazılır.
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
      role: doc.partnerRole ?? (sale ? 'customer' : 'supplier'),
      side: partnerSide,
      amount: money(doc.totals.payable),
      local: Money.parse(doc.totals.payableLocal, LOCAL_CURRENCY),
    },
  ]
  for (const l of doc.lines) {
    if (doc.partnerRole) {
      out.push({ role: sale ? 'fx_gain' : 'fx_loss', side: other, amount: money(l.netAmount) })
      continue
    }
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

/** Yerel tutarlı kur farkı çifti: gelirde hesap borçlanır, 646 alacaklanır; giderde 656 borçlanır, hesap alacaklanır. */
function fxPair(currency: string, difference: string, account: Pick<DraftLine, 'role' | 'partnerId' | 'cashboxId' | 'bankAccountId'>): DraftLine[] {
  const value = Money.parse(difference, LOCAL_CURRENCY)
  if (value.isZero()) return []
  const gain = !value.isNegative()
  // Döviz tutarı değişmez; yalnızca TL karşılığı değişir.
  const common = { amount: Money.zero(currency), local: gain ? value : value.negate() }
  return [
    { ...account, side: gain ? 'debit' : 'credit', ...common },
    { role: gain ? 'fx_gain' : 'fx_loss', side: gain ? 'credit' : 'debit', ...common },
  ]
}

/** Kapatmada oluşan kur farkı: cari / 646 ya da 656 / cari. */
export const fxDifferenceLines = (doc: {
  readonly currencyCode: string
  readonly amount: string
  readonly partnerRole: 'customer' | 'supplier'
}): DraftLine[] => fxPair(doc.currencyCode, doc.amount, { role: doc.partnerRole })

export interface FxRevaluationSource {
  readonly currencyCode: string
  readonly lines: ReadonlyArray<{
    readonly kind: 'customer' | 'supplier' | 'cashbox' | 'bank'
    readonly refId: string
    readonly bankAccountType: string
    readonly difference: string
  }>
}
/** Dönem sonu değerleme: her cari, kasa ve banka hesabının farkı kendi hesabına yazılır. */
export const fxRevaluationLines = (doc: FxRevaluationSource): DraftLine[] =>
  doc.lines.flatMap((l) =>
    fxPair(
      doc.currencyCode,
      l.difference,
      l.kind === 'cashbox'
        ? { role: 'cash', cashboxId: l.refId }
        : l.kind === 'bank'
          ? { role: BANK_ROLES[l.bankAccountType] ?? 'bank', bankAccountId: l.refId }
          : { role: l.kind, partnerId: l.refId }
    )
  )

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

/** Ödeme talebinin kaynağı (eski olayda yalnızca modülü) ve ödemenin kapattığı hesabın rolü */
const PAID_DEBTS: Readonly<Record<string, AccountRole>> = {
  payroll: 'payroll_net',
  'payroll.slip': 'payroll_net',
  'payroll.termination': 'payroll_net',
  'payroll.advance': 'cash_employee_advance',
  'payroll.garnishment': 'payroll_garnishment',
  'payroll.pension': 'payroll_pension',
  'logistics.advance': 'cash_employee_advance',
  hr: 'expense_payable',
  'hr.expense': 'expense_payable',
}
/** Fişte seçilen karşılığın rolü */
function purposeRole(purpose: string): AccountRole {
  const role = `cash_${purpose}`
  if (!isRole(role)) throw new DomainError(`bilinmeyen kasa fişi karşılığı: ${purpose}`)
  return role
}

/** Kasa ve banka fişi: hesap / karşı hesap. Virman: hedef hesap / kaynak hesap. */
export function cashEntryLines(
  doc: MoneySource &
    Place & {
      readonly type: 'in' | 'out' | 'transfer'
      readonly bankAccountType: string
      readonly targetCashboxId: string | null
      readonly targetBankAccountId: string | null
      readonly targetBankAccountType: string
      /** Ödeme taleplerini kapatan fişte talebi açan modül */
      readonly requestedBy?: string
      /** Kapatılan talepler, kaynak türüne göre */
      readonly settles?: ReadonlyArray<{ readonly sourceType: string; readonly amount: string }>
      readonly purpose?: string
    }
): DraftLine[] {
  const own: DraftLine = {
    role: placeRole(doc, doc.bankAccountType),
    side: doc.type === 'in' ? 'debit' : 'credit',
    ...amounts(doc),
    cashboxId: doc.cashboxId,
    bankAccountId: doc.bankAccountId,
  }
  const chosen = doc.purpose ? purposeRole(doc.purpose) : undefined
  if (doc.type === 'in') return [own, { role: chosen ?? 'cash_entry_in', side: 'credit', ...amounts(doc) }]
  // Net ücret, çıkış ve masraf ödemesi personel borcunu kapatır; ikinci kez gider yazılmaz.
  if (doc.type === 'out') {
    // Talepler TL'dir; ücret, avans ve masraf aynı fişle ödenirse her biri kendi hesabını kapatır.
    if (doc.settles?.length)
      return [...doc.settles.map((s): DraftLine => ({ role: PAID_DEBTS[s.sourceType] ?? 'cash_entry_out', side: 'debit', amount: Money.parse(s.amount, doc.currencyCode) })), own]
    return [{ role: PAID_DEBTS[doc.requestedBy ?? ''] ?? chosen ?? 'cash_entry_out', side: 'debit', ...amounts(doc) }, own]
  }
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

type Center = { readonly id: string; readonly type: CostCenterType }
type CenterOf = (code: string) => Center | undefined
const tl = (text: string) => Money.parse(text, LOCAL_CURRENCY)
const costLine = (prefix: 'payroll_cost' | 'depreciation' | 'expense_cost', center: Center | undefined, amount: Money): DraftLine => ({
  role: `${prefix}_${center?.type ?? 'admin'}`,
  side: 'debit',
  amount,
  ...(center ? { costCenterId: center.id } : {}),
})
const filled = (lines: readonly DraftLine[]) => lines.filter((l) => !l.amount.isZero())

export interface ExpenseSource {
  readonly costCenter: string
  /** KDV dahil */
  readonly amount: string
  readonly taxAmount: string
}
export const expenseLines = (doc: ExpenseSource, centerOf: (code: string) => Center | undefined): DraftLine[] =>
  filled([
    costLine('expense_cost', centerOf(doc.costCenter), tl(doc.amount).subtract(tl(doc.taxAmount))),
    { role: 'expense_vat', side: 'debit', amount: tl(doc.taxAmount) },
    { role: 'expense_payable', side: 'credit', amount: tl(doc.amount) },
  ])

export interface TerminationSource {
  readonly costCenter?: string
  readonly severance: string
  readonly noticePay: string
  readonly leavePay: string
  readonly sgkEmployee?: string
  readonly sgkEmployer?: string
  readonly incomeTax?: string
  readonly stampTax?: string
  readonly net: string
}

/** Çıkış hesabı: kıdem, ihbar, izin ücreti ve işveren payı gidere borç; net 335, vergiler 360, primler 361 alacak. */
export function terminationLines(doc: TerminationSource, centerOf: CenterOf): DraftLine[] {
  const { sgkEmployee, sgkEmployer, incomeTax, stampTax } = doc
  if (sgkEmployee === undefined || sgkEmployer === undefined || incomeTax === undefined || stampTax === undefined)
    throw new DomainError('çıkış hesabı bu sürümden önce kesinleşmiş, kesinti ayrıntısı yok; hesabı geri alıp yeniden kesinleştirin')
  const cost = tl(doc.severance).add(tl(doc.noticePay)).add(tl(doc.leavePay)).add(tl(sgkEmployer))
  return filled([
    costLine('payroll_cost', centerOf(doc.costCenter ?? ''), cost),
    { role: 'payroll_net', side: 'credit', amount: tl(doc.net) },
    { role: 'payroll_income_tax', side: 'credit', amount: tl(incomeTax) },
    { role: 'payroll_stamp_tax', side: 'credit', amount: tl(stampTax) },
    { role: 'payroll_sgk', side: 'credit', amount: tl(sgkEmployee).add(tl(sgkEmployer)) },
  ])
}

export interface SeveranceProvisionSource {
  /** Merkezin önceki karşılığa göre farkı; azalışta eksi */
  readonly costCenters: ReadonlyArray<{ readonly costCenter: string; readonly change: string }>
}

/** Kıdem karşılığı: artış gidere borç, karşılığa alacak; azalış aynı hesapların tersine yazılır (ADR-0052). */
export function severanceProvisionLines(doc: SeveranceProvisionSource, centerOf: CenterOf): DraftLine[] {
  return filled(
    doc.costCenters.flatMap((c): DraftLine[] => {
      const change = tl(c.change)
      const cost = costLine('payroll_cost', centerOf(c.costCenter), change.isNegative() ? change.negate() : change)
      return [
        { ...cost, side: change.isNegative() ? 'credit' : 'debit' },
        { role: 'payroll_severance_provision', side: change.isNegative() ? 'debit' : 'credit', amount: cost.amount },
      ]
    })
  )
}

/** Bakım iş emri parçayı üretim hareketiyle çeker (ADR-0027), ama ürettiği bir mal yoktur. */
const MAINTENANCE_ORDER = 'maintenance.work-order'

export interface StockSource {
  readonly currencyCode: string
  /** Maliyet düzeltmesiyse düzeltilen giriş */
  readonly adjusts?: 'receipt' | 'production' | 'landed'
  /** Hareketi isteyen belgenin türü */
  readonly sourceType?: string
  readonly entries: ReadonlyArray<{
    readonly variantId: string
    /** Artı: stok değeri arttı; düzeltmenin `variance` kaydında çıkmış malın maliyeti arttı */
    readonly value: string
    readonly accountRole: 'inventory' | 'cogs' | 'variance' | 'scrap' | 'production'
  }>
}

/**
 * Stok değerleme kayıtları (ADR-0034). Satın alınan malın girişini ve iadesini fatura yazar; burada atlanır.
 * Çıkış: 621 / stok. Sayım: stok / 397 ya da 197 / stok. Fire: 659 / stok. Üretime çıkış: 710 / stok ve
 * 151 / 711; üretimden giriş: stok / 151. Bakımda kullanılan parça gider yazılır, yarı mamule girmez: 770 / stok. Fiyat farkının çıkmış mala düşen payı: 621 / stok.
 * Sonradan eklenen masraf payı: stok ve 621 / 157.
 */
export function stockLines(doc: StockSource): DraftLine[] {
  if (doc.currencyCode !== LOCAL_CURRENCY)
    throw new DomainError(`stok değeri ${doc.currencyCode} cinsinden; fiş yalnızca ${LOCAL_CURRENCY} değerle oluşur`)
  return doc.entries.flatMap((e) => {
    const value = tl(e.value)
    const [up, amount] = value.isNegative() ? [false, value.negate()] : [true, value]
    /** Değer artıyken `debit` borç, `credit` alacaktır; eksiyken yer değiştirir. */
    const pair = (debit: AccountRole, credit: AccountRole): DraftLine[] =>
      filled([
        { role: up ? debit : credit, side: 'debit', amount, variantId: e.variantId },
        { role: up ? credit : debit, side: 'credit', amount, variantId: e.variantId },
      ])
    if (doc.adjusts === 'landed') return pair(e.accountRole === 'variance' ? 'stock_price_variance' : 'purchase_goods', 'stock_landed_cost')
    if (doc.adjusts) {
      if (e.accountRole === 'variance')
        return pair('stock_price_variance', doc.adjusts === 'production' ? 'stock_wip' : 'purchase_goods')
      return doc.adjusts === 'production' ? pair('purchase_goods', 'stock_wip') : []
    }
    switch (e.accountRole) {
      case 'inventory':
        return []
      case 'cogs':
        return pair('purchase_goods', 'stock_cogs')
      case 'variance':
        return pair('purchase_goods', up ? 'stock_count_surplus' : 'stock_count_shortage')
      case 'scrap':
        return pair('purchase_goods', 'stock_scrap')
      case 'production':
        if (doc.sourceType === MAINTENANCE_ORDER) return pair('purchase_goods', 'stock_maintenance')
        return up
          ? pair('purchase_goods', 'stock_wip')
          : [...pair('purchase_goods', 'stock_material'), ...pair('stock_material_applied', 'stock_wip')]
    }
  })
}

const ASSET_ROLES: Record<string, AccountRole> = {
  land: 'asset_land',
  building: 'asset_building',
  machinery: 'asset_machinery',
  vehicle: 'asset_vehicle',
  fixture: 'asset_fixture',
  other_tangible: 'asset_other_tangible',
  rights: 'asset_rights',
  leasehold: 'asset_leasehold',
  other_intangible: 'asset_other_intangible',
}
const INTANGIBLE: readonly string[] = ['rights', 'leasehold', 'other_intangible']
function assetRoles(group: string | undefined) {
  const cost = ASSET_ROLES[group ?? 'other_tangible']
  if (!cost) throw new DomainError(`bilinmeyen sabit kıymet hesap grubu: ${group}`)
  const accumulated: AccountRole = INTANGIBLE.includes(group ?? '') ? 'accumulated_intangible' : 'accumulated_tangible'
  return { cost, accumulated }
}

export interface DepreciationSource {
  readonly lines: ReadonlyArray<{ readonly costCenter: string; readonly accountGroup?: string; readonly amount: string }>
}

/** Amortisman: masraf merkezinin gideri / birikmiş amortisman (257 ya da 268). */
export const depreciationLines = (doc: DepreciationSource, centerOf: CenterOf): DraftLine[] =>
  filled(
    doc.lines.flatMap((l): DraftLine[] => [
      costLine('depreciation', centerOf(l.costCenter), tl(l.amount)),
      { role: assetRoles(l.accountGroup).accumulated, side: 'credit', amount: tl(l.amount) },
    ])
  )

export interface RevaluationSource {
  readonly lines: ReadonlyArray<{ readonly accountGroup: string; readonly costIncrease: string; readonly accumulatedIncrease: string }>
}

/** Yeniden değerleme: kıymetin hesabı borç, birikmiş amortisman ve değer artış fonu (522) alacak. */
export const revaluationLines = (doc: RevaluationSource): DraftLine[] =>
  filled(
    doc.lines.flatMap((l): DraftLine[] => {
      const { cost, accumulated } = assetRoles(l.accountGroup)
      return [
        { role: cost, side: 'debit', amount: tl(l.costIncrease) },
        { role: accumulated, side: 'credit', amount: tl(l.accumulatedIncrease) },
        { role: 'asset_revaluation', side: 'credit', amount: tl(l.costIncrease).subtract(tl(l.accumulatedIncrease)) },
      ]
    })
  )

export interface DisposalSource {
  readonly kind: string
  readonly cost: string
  readonly accumulated: string
  readonly saleAmount: string
  readonly accountGroup?: string
  /** Kıymetin değer artış fonundaki (522) payı */
  readonly revaluationSurplus?: string
}

/**
 * Elden çıkarma: birikmiş amortisman borç, maliyet alacak. Satışta faturanın "sabit kıymet satışı" alacağı kapanır;
 * bedel ile net defter değerinin farkı kâr (679) ya da zarardır (689). Hurda ve kayıpta net değerin tamamı zarardır.
 * Yeniden değerlenmiş kıymetin fondaki payı birikmiş amortisman gibi kapanır (VUK mükerrer 298/Ç, 537 sıra no.lu tebliğ md. 12).
 */
export function disposalLines(doc: DisposalSource): DraftLine[] {
  const { cost, accumulated } = assetRoles(doc.accountGroup)
  const sale = tl(doc.saleAmount)
  const surplus = tl(doc.revaluationSurplus ?? '0')
  const result = sale.add(tl(doc.accumulated)).add(surplus).subtract(tl(doc.cost))
  return filled([
    { role: accumulated, side: 'debit', amount: tl(doc.accumulated) },
    { role: 'asset_revaluation', side: 'debit', amount: surplus },
    { role: 'sales_asset', side: 'debit', amount: sale },
    { role: cost, side: 'credit', amount: tl(doc.cost) },
    result.isNegative()
      ? { role: 'asset_loss', side: 'debit', amount: result.negate() }
      : { role: 'asset_gain', side: 'credit', amount: result },
  ])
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
