/**
 * Pusula dağıtımı ve çalışanın kendi pusulaları (ADR-0085). Hesabı olan personel pusulasını sistemde görür ve bildirim
 * alır; olmayana istenirse PDF ekli e-posta gider; kalanı elden verilir. Dağıtılmamış pusulayı çalışan göremez.
 */
import { AuthorizationError, ConflictError, NotFoundError, ValidationError, __, amountText, dateText, decimalText, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type PrintDocument, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetMySlip, GetSlipDelivery, ListMySlips, MarkMySlipViewed, SendSlips, type MySlipDto, type PayrollLetterheadDto, type SlipDeliveryDto, type SlipDetailDto } from '../contracts/index.ts'
import { tl } from '../domain/legal.ts'
import type { Letterhead, PayrollDeps } from './deps.ts'
import type { SlipRow } from './slip.ts'
import { slipDetail } from './slip-queries.ts'
import { monthPeople, requireAllPeople } from './timesheet-fill.ts'

const SEND = { permission: 'payroll.slip.send' } as const
const MINE = { permission: 'payroll.my-slip.read' } as const
const SLIP = 'payroll.slip'
type Channel = SlipDeliveryDto['rows'][number]['channel']

export function slipDocument(slip: SlipDetailDto, company: Letterhead): PrintDocument {
  const money = (v: string) => amountText(v)
  const less = (a: string, b: string) => money(tl(a).subtract(tl(b)).toDecimalString())
  const lines = (kind: 'earning' | 'deduction') => slip.lines.filter((l) => l.kind === kind)
  return {
    title: sourceText('Ücret hesap pusulası'),
    number: dateText(slip.month),
    issuer: { name: company.name, lines: [company.address, ...company.facts.map((f) => `${f.label}: ${f.value}`)] },
    parties: [{ title: sourceText('Personel'), name: slip.employeeName, lines: [sourceText('Personel no: {no}', { no: slip.employeeNo }), slip.department, slip.sgkNo && sourceText('SGK sicil no: {no}', { no: slip.sgkNo })] }],
    facts: [
      { label: sourceText('Dönem'), value: dateText(slip.month) },
      { label: sourceText('Prim günü'), value: String(slip.days) },
      { label: sourceText('Prime esas kazanç'), value: money(slip.sgkBase) },
      { label: sourceText('Gelir vergisi matrahı'), value: money(slip.taxBase) },
      { label: sourceText('Kümülatif matrah'), value: money(tl(slip.taxPrior).add(tl(slip.taxBase)).toDecimalString()) },
    ],
    table: {
      columns: [
        { label: sourceText('Kazanç ve kesinti'), fill: true },
        { label: sourceText('Gün / saat'), align: 'right' },
        { label: sourceText('Kazanç (TL)'), align: 'right' },
        { label: sourceText('Kesinti (TL)'), align: 'right' },
      ],
      rows: [
        ...lines('earning').map((l) => ({ cells: [l.name, l.quantity ? decimalText(l.quantity) : '', money(l.amount), ''] })),
        { cells: [sourceText('SGK primi, işçi payı'), '', '', money(slip.sgkEmployee)] },
        { cells: [sourceText('İşsizlik sigortası, işçi payı'), '', '', money(slip.unemploymentEmployee)] },
        { cells: [sourceText('Gelir vergisi (istisna düşülmüş)'), '', '', less(slip.tax, slip.taxExemption)] },
        { cells: [sourceText('Damga vergisi (istisna düşülmüş)'), '', '', less(slip.stamp, slip.stampExemption)] },
        ...lines('deduction').map((l) => ({ cells: [l.name, '', '', money(l.amount)] })),
      ],
    },
    totals: [
      { label: sourceText('Brüt toplam'), value: money(slip.gross) },
      { label: sourceText('Net ücret'), value: money(slip.net) },
      { label: sourceText('Ödenecek'), value: money(slip.payable), strong: true },
    ],
  }
}

const readId = (key: 'id' | 'periodId') => (raw: unknown) => {
  const r = new InputReader(raw)
  const value = r.text(key, { required: true, pattern: ID }) ?? ''
  r.done()
  return value
}

export function slipDeliveryHandlers(deps: PayrollDeps) {
  const { t } = deps
  async function load(ctx: Pick<HandlerContext, 'can' | 'principal' | 'correspondence'>, periodId: string) {
    await requireAllPeople(ctx as HandlerContext)
    const period = await t.periods.findOne({ id: periodId })
    if (!period) throw new NotFoundError(__('Bordro dönemi bulunamadı.'))
    const people = new Map((await monthPeople(deps, period.month)).map((p) => [p.employeeId, p]))
    const rows = (await t.slips.find({ period_id: period.id }, { orderBy: [['employee_no', 'asc']] })).map((slip) => {
      const person = people.get(slip.employee_id)
      const channel: Channel = person?.userId ? 'account' : person?.email && ctx.correspondence.canSend ? 'email' : 'print'
      return { slip, channel, userId: person?.userId ?? '', email: person?.email ?? '' }
    })
    return { period, rows }
  }

  const delivery: QueryHandlerRegistration<{ periodId: string }, SlipDeliveryDto> = {
    query: GetSlipDelivery,
    access: SEND,
    validate: (raw) => ({ periodId: readId('periodId')(raw) }),
    async handle({ periodId }, ctx) {
      const { period, rows } = await load(ctx as HandlerContext, periodId)
      return {
        month: period.month,
        isPosted: period.status === 'posted',
        sentAt: period.slips_sent_at,
        canEmail: ctx.correspondence.canSend,
        version: period.version,
        rows: rows.map(({ slip, channel, email }) => ({ slipId: slip.id, employeeNo: slip.employee_no, employeeName: slip.employee_name, channel, email, emailedTo: slip.emailed_to, viewedAt: slip.viewed_at })),
      }
    },
  }
  const send: CommandHandlerRegistration<{ periodId: string; version: number; email: boolean }, { notified: number; emailed: number; printed: number }> = {
    command: SendSlips,
    access: SEND,
    validate(raw) {
      const r = new InputReader(raw)
      const value = { periodId: r.text('periodId', { required: true, pattern: ID }) ?? '', version: r.int('version', { required: true, min: 1 }) ?? 0, email: r.bool('email') ?? false }
      r.done()
      return value
    },
    async handle(x, ctx) {
      const { period, rows } = await load(ctx, x.periodId)
      if (period.status !== 'posted') throw new ConflictError(__('Pusula, dönem kesinleşince dağıtılır.'))
      const first = !period.slips_sent_at
      const now = ctx.now().toISOString()
      if (first) await t.periods.updateVersioned({ id: period.id }, x.version, { slips_sent_at: now, updated_at: now })
      const company = await deps.s.letterhead()
      const month = dateText(period.month)
      const out = { notified: 0, emailed: 0, printed: 0 }
      for (const { slip, channel, userId, email } of rows) {
        if (channel === 'account') {
          // İkinci dağıtım yalnızca e-posta bekleyenler içindir; aynı bildirim yinelenmez.
          if (first) out.notified += await ctx.notifications.notify([userId], { kind: 'payroll.slip-ready', title: sourceText('{month} ücret pusulanız hazır', { month }), link: `/payroll/my-slips/${slip.id}`, includeActor: true })
        } else if (channel === 'email' && x.email) {
          if (slip.emailed_to) continue
          const detail = await slipDetail(deps, slip)
          const data = await ctx.documents.pdf(slipDocument(detail, company))
          await ctx.correspondence.send(SLIP, slip.id, {
            recipient: email,
            subject: sourceText('{month} ücret pusulanız', { month }),
            body: sourceText('Merhaba {name},\n\n{month} ayına ait ücret hesap pusulanız ektedir.\n\n{company}', { name: slip.employee_name, month, company: company.name }),
            attachments: [{ name: sourceText('pusula-{month}.pdf', { month: slip.month }), data }],
          })
          await t.slips.update({ id: slip.id }, { emailed_to: email })
          out.emailed++
        } else out.printed++
      }
      if (!first && !out.emailed) throw new ValidationError(__('Gönderilecek yeni pusula yok.'), [])
      ctx.audit.resource('payroll.period', period.id)
      return out
    },
  }

  // --- Çalışanın kendi pusulaları -----------------------------------------------------------------

  /** Yalnızca kendisinin, kesinleşmiş ve dağıtılmış pusulası; başkasınınki yokmuş gibidir. */
  async function mySlip(id: string): Promise<SlipRow> {
    const me = await deps.s.myEmployeeId()
    const slip = me ? await t.slips.findOne({ id, employee_id: me }) : undefined
    const period = slip && (await t.periods.findOne({ id: slip.period_id }))
    if (!slip || period?.status !== 'posted' || !period.slips_sent_at) throw new NotFoundError(__('Pusula bulunamadı.'))
    return slip
  }
  const mine: QueryHandlerRegistration<Record<string, never>, readonly MySlipDto[] | null> = {
    query: ListMySlips,
    access: MINE,
    async handle() {
      const me = await deps.s.myEmployeeId()
      if (!me) return null
      const open = new Set((await t.periods.find({ status: 'posted' })).filter((p) => p.slips_sent_at).map((p) => p.id))
      return (await t.slips.find({ employee_id: me }, { orderBy: [['month', 'desc']] })).filter((s) => open.has(s.period_id)).map((s) => ({ id: s.id, month: s.month, gross: s.gross, payable: s.payable }))
    },
  }
  const one: QueryHandlerRegistration<{ id: string }, SlipDetailDto & { company: PayrollLetterheadDto }> = {
    query: GetMySlip,
    access: MINE,
    validate: (raw) => ({ id: readId('id')(raw) }),
    async handle({ id }) {
      const slip = await mySlip(id)
      const company = await deps.s.letterhead().catch((error: unknown): Letterhead => {
        // Antet şirket kartını okur; göremeyen çalışanın pusulası antetsiz açılır.
        if (error instanceof AuthorizationError) return { name: '', address: '', logoUrl: '', facts: [] }
        throw error
      })
      return { ...(await slipDetail(deps, slip)), company }
    },
  }
  const viewed: CommandHandlerRegistration<{ id: string }, void> = {
    command: MarkMySlipViewed,
    access: MINE,
    validate: (raw) => ({ id: readId('id')(raw) }),
    async handle({ id }, ctx) {
      const slip = await mySlip(id)
      if (!slip.viewed_at) await t.slips.update({ id: slip.id }, { viewed_at: ctx.now().toISOString() })
      ctx.audit.resource(SLIP, slip.id)
    },
  }
  return { queries: [delivery, mine, one], commands: [send, viewed] }
}
