/** Ödeme hatırlatması (ADR-0081): müşterinin açık faturalarının PDF listesi ve e-postayla gönderilmesi. */
import { DomainError, Money, NotFoundError, __, sourceText } from '@atlas/kernel'
import { ID, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import { GetOpenItemsPdf, GetReminderDraft, SendPaymentReminder, type OpenItemsPdfDto, type ReminderDraftDto } from '../contracts/index.ts'
import { daysBetween } from '../domain/aging.ts'
import { isSettling } from '../domain/settlement.ts'
import { isReturn } from '../domain/invoice.ts'
import { openSlicesAt, placeOf, type OpenSlice } from './aging.ts'
import { COLLECT, PARTNER_RESOURCE, writeNote } from './collections.ts'
import { LEDGER_READ, today, type FinanceDeps } from './deps.ts'
import { validator } from './documents.ts'
import { printed } from './format.ts'
import { invoiceTypes } from './settlement.ts'

type Ctx = Omit<HandlerContext, 'publish'>

const sumByCurrency = (slices: readonly OpenSlice[]): Money[] => {
  const sums = new Map<string, Money>()
  for (const s of slices) sums.set(s.amount.currency, (sums.get(s.amount.currency) ?? Money.zero(s.amount.currency)).add(s.amount))
  return [...sums.values()].filter((m) => !m.isZero())
}
const amountsText = (sums: readonly Money[]) => sums.map((m) => `${printed.money(m.toDecimalString())} ${m.currency}`).join(' + ')

/** Müşterinin açık alacak kalemleri; iade ve dağıtılmamış tahsilat eksi tutarlıdır. */
async function customerItems(deps: FinanceDeps, partnerId: string, day: string): Promise<OpenSlice[]> {
  const slices = await openSlicesAt(deps, await deps.t.ledger.find({ partner_id: partnerId }), day, partnerId)
  const types = await invoiceTypes(deps, slices.map((s) => s.entry))
  return slices.filter((s) => placeOf(s, types).side === 'receivable').sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}
const isDebt = (s: OpenSlice) => !isSettling(s.entry.doc_type) && !s.amount.isNegative()
const overdueItems = (items: readonly OpenSlice[], day: string) => items.filter((s) => isDebt(s) && s.dueDate < day)

async function pdf(deps: FinanceDeps, ctx: Ctx, partnerId: string): Promise<OpenItemsPdfDto> {
  const day = today(ctx)
  const [partner, company, logo, items, accounts, banks] = await Promise.all([
    deps.partners.get(partnerId),
    deps.refs.company(),
    deps.refs.logo(),
    customerItems(deps, partnerId, day),
    deps.t.bankAccounts.find({ type: 'current', is_active: 1 }),
    deps.refs.banks(),
  ])
  if (!partner) throw new NotFoundError(__('Cari bulunamadı.'))
  if (!items.some(isDebt)) throw new DomainError(__('Müşterinin açık faturası yok.'))
  const types = await invoiceTypes(deps, items.map((s) => s.entry))
  const bank = new Map(banks.map((b) => [b.id, b.name]))
  const label = (s: OpenSlice) => {
    if (isSettling(s.entry.doc_type)) return sourceText('Faturaya bağlanmamış ödemeniz')
    const type = types.get(s.entry.doc_id)
    return type && isReturn(type) ? sourceText('İade faturası') : type ? sourceText('Fatura') : sourceText('Diğer borç')
  }
  const payable = accounts.filter((a) => a.iban).map((a) => [a.bank_id ? bank.get(a.bank_id) : a.name, a.iban.replace(/(.{4})(?=.)/g, '$1 '), a.currency_code].filter(Boolean).join(' · '))
  const taxed = [company.taxOffice, company.taxNumber].filter(Boolean).join(' ')
  return {
    filename: `${sourceText('acik-faturalar')}-${partner.code}.pdf`,
    data: await ctx.documents.pdf({
      title: sourceText('Açık fatura listesi'),
      number: partner.code,
      issuer: { name: company.name, ...(logo ? { logo } : {}), lines: [company.address, [company.phone, company.email].filter(Boolean).join(' · '), taxed && sourceText('Vergi dairesi / no: {taxed}', { taxed })] },
      parties: [{ title: sourceText('Sayın'), name: partner.name, lines: [partner.accountant?.name ?? ''] }],
      facts: [{ label: sourceText('Tarih'), value: printed.day(day) }],
      table: {
        columns: [
          { label: sourceText('Belge') },
          { label: sourceText('Açıklama'), fill: true },
          { label: sourceText('Tarih') },
          { label: sourceText('Vade') },
          { label: sourceText('Gecikme (gün)'), align: 'right' },
          { label: sourceText('Kalan'), align: 'right' },
        ],
        rows: items.map((s) => ({
          cells: [
            s.entry.doc_no,
            label(s),
            printed.day(s.entry.date),
            isDebt(s) ? printed.day(s.dueDate) : '',
            isDebt(s) && s.dueDate < day ? String(daysBetween(s.dueDate, day)) : '',
            `${printed.money(s.amount.toDecimalString())} ${s.amount.currency}`,
          ],
        })),
      },
      totals: [
        ...sumByCurrency(overdueItems(items, day)).map((m) => ({ label: sourceText('Vadesi geçen ({currency})', { currency: m.currency }), value: printed.money(m.toDecimalString()) })),
        ...sumByCurrency(items).map((m) => ({ label: sourceText('Toplam ({currency})', { currency: m.currency }), value: printed.money(m.toDecimalString()), strong: true })),
      ],
      ...(payable.length ? { notes: [{ title: sourceText('Banka hesaplarımız'), text: payable.join('\n') }] } : {}),
    }),
  }
}

const byPartner = validator((r) => ({ partnerId: r.text('partnerId', { required: true, pattern: ID }) ?? '' }))

export function paymentReminderQueryHandlers(deps: FinanceDeps) {
  const file: QueryHandlerRegistration<{ partnerId: string }, OpenItemsPdfDto> = {
    query: GetOpenItemsPdf,
    access: LEDGER_READ,
    validate: byPartner,
    handle: ({ partnerId }, ctx) => pdf(deps, ctx, partnerId),
  }
  const draft: QueryHandlerRegistration<{ partnerId: string }, ReminderDraftDto> = {
    query: GetReminderDraft,
    access: LEDGER_READ,
    validate: byPartner,
    async handle({ partnerId }, ctx) {
      const day = today(ctx)
      const [partner, company, items] = await Promise.all([deps.partners.get(partnerId), deps.refs.company(), customerItems(deps, partnerId, day)])
      const late = overdueItems(items, day)
      return {
        canSend: ctx.correspondence.canSend,
        recipient: partner?.accountant?.email || partner?.email || '',
        subject: late.length ? sourceText('Vadesi geçen faturalarınız · {company}', { company: company.name }) : sourceText('Açık faturalarınız · {company}', { company: company.name }),
        body: [
          partner?.accountant ? sourceText('Sayın {name},', { name: partner.accountant.name }) : sourceText('Merhaba,'),
          '',
          late.length
            ? sourceText('{date} itibarıyla vadesi geçen {count} faturanızın toplamı {amount}.', { date: printed.day(day), count: late.length, amount: amountsText(sumByCurrency(late)) })
            : sourceText('{date} itibarıyla açık faturalarınızın toplamı {amount}.', { date: printed.day(day), amount: amountsText(sumByCurrency(items.filter(isDebt))) }),
          sourceText('Fatura listesi ve banka hesaplarımız ektedir. Ödemeyi yaptıysanız bu iletiyi dikkate almayın; yapmadıysanız ödeme gününüzü yanıtlayarak bildirmenizi rica ederiz.'),
          '',
          sourceText('İyi çalışmalar dileriz.'),
          company.name,
        ].join('\n'),
      }
    },
  }
  return [file, draft]
}

export function paymentReminderCommandHandlers(deps: FinanceDeps) {
  const send: CommandHandlerRegistration<{ partnerId: string; recipient: string; subject: string; body: string }, { id: string }> = {
    command: SendPaymentReminder,
    access: COLLECT,
    validate: validator((r) => ({
      partnerId: r.text('partnerId', { required: true, pattern: ID }) ?? '',
      // Adres, konu ve metin kuralları yazışma servisindedir (ADR-0024).
      recipient: r.text('recipient', { required: true, max: 254 }) ?? '',
      subject: r.text('subject', { required: true, max: 200 }) ?? '',
      body: r.text('body', { required: true, max: 20_000 }) ?? '',
    })),
    async handle({ partnerId, ...message }, ctx) {
      const { filename, data } = await pdf(deps, ctx, partnerId)
      await ctx.correspondence.send(PARTNER_RESOURCE, partnerId, { ...message, attachments: [{ name: filename, data }] })
      const id = await writeNote(deps, ctx, { partnerId, channel: 'email', result: 'reminded', note: message.recipient })
      await ctx.activity.note(PARTNER_RESOURCE, partnerId, sourceText('Ödeme hatırlatması {recipient} adresine e-postayla gönderildi.', { recipient: message.recipient }))
      return { id }
    },
  }
  return [send]
}
