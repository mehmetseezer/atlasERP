/**
 * Teklif ve siparişin PDF'i ve e-postayla gönderilmesi (Modül Kitapçığı sales, "Kapsam" ve "Bildirimler"). İleti kaydın
 * yazışmasına düşer (ADR-0024); taslak teklif e-postayla gönderilince "gönderildi" olur.
 */
import { AuthorizationError, DomainError, ValidationError, sourceText } from '@atlas/kernel'
import {
  ID,
  InputReader,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PrintDocument,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  EmailQuotation,
  EmailSalesOrder,
  GetDocumentEmailDraft,
  GetDocumentPdf,
  type DocumentEmailDraftDto,
  type DocumentPdfDto,
  type EmailDocumentInput,
  type QuotationDetailDto,
  type SalesOrderDetailDto,
} from '../contracts/index.ts'
import { documentNo, printed } from './format.ts'
import { O_READ, ORDER_RESOURCE, QUOTATION_RESOURCE, type SalesDeps } from './deps.ts'
import { orderDetail } from './orders.ts'
import type { CustomerRef } from './ports/catalog.ts'
import { markSent, quotationDetail } from './quotations.ts'

type Kind = 'quotation' | 'order'
type Ctx = Omit<HandlerContext, 'publish'>
type Detail = QuotationDetailDto | SalesOrderDetailDto

const TITLE: Readonly<Record<Kind, string>> = { quotation: sourceText('Satış teklifi'), order: sourceText('Satış siparişi') }
/** Müşteriye giden sipariş belgesi onaylanmış siparişindir. */
const CONFIRMED: readonly string[] = ['confirmed', 'done']

async function open(deps: SalesDeps, ctx: Ctx, kind: Kind, id: string): Promise<Detail> {
  if (kind === 'order') return orderDetail(deps, ctx, id)
  if (!(await ctx.can('sales.quotation.read'))) throw new AuthorizationError(sourceText('Teklifleri görüntüleme yetkiniz yok.'))
  return quotationDetail(deps, ctx, id)
}

function facts(doc: Detail): NonNullable<PrintDocument['facts']> {
  const more =
    'validUntil' in doc
      ? [{ label: sourceText('Geçerlilik'), value: printed.day(doc.validUntil) }]
      : [
          { label: sourceText('İstenen teslim'), value: printed.day(doc.requestedDate) },
          { label: sourceText('Müşteri sipariş no'), value: doc.customerPoNo },
        ]
  return [{ label: sourceText('Tarih'), value: printed.day(doc.documentDate) }, ...more, { label: sourceText('Para birimi'), value: doc.currencyCode }].filter((f) => f.value)
}

async function printDocument(deps: SalesDeps, kind: Kind, doc: Detail, customer: CustomerRef | undefined): Promise<PrintDocument> {
  const [company, logo] = await Promise.all([deps.refs.company(), deps.refs.logo()])
  const address = (id: string | null) => customer?.addresses.find((a) => a.id === id)?.text ?? ''
  const t = doc.totals
  const taxed = [company.taxOffice, company.taxNumber].filter(Boolean).join(' ')
  const discounted = doc.lines.some((l) => Number(l.discountPercent) > 0)
  return {
    title: TITLE[kind],
    number: documentNo(doc),
    issuer: {
      ...(logo ? { logo } : {}),
      name: company.legalName,
      lines: [
        company.address,
        [company.phone, company.email].filter(Boolean).join(' · '),
        taxed && sourceText('Vergi dairesi / no: {taxed}', { taxed }),
        company.mersisNo && sourceText('MERSİS no: {mersisNo}', { mersisNo: company.mersisNo }),
      ],
    },
    parties: [
      {
        title: sourceText('Müşteri'),
        name: customer?.name ?? doc.customerName,
        lines: [
          customer?.people.find((p) => p.id === doc.contactPersonId)?.name ?? '',
          address(doc.invoiceAddressId),
          customer?.taxNumber ? sourceText('Vergi no: {taxNumber}', { taxNumber: customer.taxNumber }) : '',
          doc.deliveryAddressId && doc.deliveryAddressId !== doc.invoiceAddressId ? sourceText('Teslimat: {deliveryAddressId}', { deliveryAddressId: address(doc.deliveryAddressId) }) : '',
        ],
      },
    ],
    facts: facts(doc),
    table: {
      columns: [
        { label: sourceText('Kod') },
        { label: sourceText('Açıklama'), fill: true },
        { label: sourceText('Miktar'), align: 'right' },
        { label: sourceText('Birim fiyat'), align: 'right' },
        ...(discounted ? [{ label: sourceText('İskonto'), align: 'right' as const }] : []),
        { label: sourceText('Tutar'), align: 'right' },
      ],
      rows: doc.lines.map((l) =>
        l.type === 'product'
          ? {
              cells: [
                l.variantCode,
                l.isOptional ? `${l.description} (opsiyonel, toplama girmez)` : l.description,
                `${printed.qty(l.qty)} ${l.uomCode ?? ''}`.trim(),
                printed.price(l.unitPrice),
                ...(discounted ? [Number(l.discountPercent) > 0 ? `%${printed.qty(l.discountPercent)}` : ''] : []),
                printed.money(l.subtotal),
              ],
            }
          : { kind: l.type, cells: [l.description] }
      ),
    },
    totals: [
      ...(Number(t.discount) > 0 ? [{ label: sourceText('İskonto'), value: printed.money(t.discount) }] : []),
      { label: sourceText('Matrah'), value: printed.money(t.subtotal) },
      { label: sourceText('KDV'), value: printed.money(t.tax) },
      ...(Number(t.withholding) > 0 ? [{ label: sourceText('KDV tevkifatı'), value: `−${printed.money(t.withholding)}` }] : []),
      { label: sourceText('Genel toplam ({currencyCode})', { currencyCode: doc.currencyCode }), value: printed.money(t.total), strong: true },
    ],
    ...(doc.notesCustomer ? { notes: [{ title: sourceText('Not'), text: doc.notesCustomer }] } : {}),
  }
}

async function pdfOf(deps: SalesDeps, ctx: Ctx, kind: Kind, doc: Detail): Promise<DocumentPdfDto> {
  if (!doc.lines.some((l) => l.type === 'product')) throw new DomainError(sourceText('Ürün satırı olmayan belgenin PDF çıktısı alınmaz.'))
  const customer = await deps.partners.get(doc.customerId)
  return {
    filename: `${documentNo(doc).replaceAll(' / ', '-')}.pdf`,
    data: await ctx.documents.pdf(await printDocument(deps, kind, doc, customer)),
  }
}

const readRef = (input: unknown) => {
  const r = new InputReader(input)
  const kind = r.text('kind', { required: true, pattern: /^(quotation|order)$/ }) as Kind
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { kind, id }
}

export function sendingQueryHandlers(deps: SalesDeps) {
  const pdf: QueryHandlerRegistration<{ kind: Kind; id: string }, DocumentPdfDto> = {
    query: GetDocumentPdf,
    access: O_READ,
    validate: readRef,
    handle: async ({ kind, id }, ctx) => pdfOf(deps, ctx, kind, await open(deps, ctx, kind, id)),
  }
  const draft: QueryHandlerRegistration<{ kind: Kind; id: string }, DocumentEmailDraftDto> = {
    query: GetDocumentEmailDraft,
    access: O_READ,
    validate: readRef,
    async handle({ kind, id }, ctx) {
      const doc = await open(deps, ctx, kind, id)
      const [customer, company] = await Promise.all([deps.partners.get(doc.customerId), deps.refs.company()])
      const person = customer?.people.find((p) => p.id === doc.contactPersonId)
      const issuer = company.tradeName || company.legalName
      const isDraft = doc.status === 'draft'
      const no = isDraft ? '' : ` ${documentNo(doc)}`
      const total = `${printed.money(doc.totals.total)} ${doc.currencyCode}`
      return {
        canSend: ctx.correspondence.canSend,
        recipient: person?.email || customer?.email || '',
        subject: `${TITLE[kind]}${no} · ${issuer}`,
        body: [
          person ? sourceText('Sayın {name},', { name: person.name }) : sourceText('Merhaba,'),
          '',
          kind === 'quotation'
            ? sourceText('{total} tutarındaki teklifimiz ektedir.{validUntil}', { total, validUntil: 'validUntil' in doc && doc.validUntil ? sourceText(' Teklifimiz {validUntil} tarihine kadar geçerlidir.', { validUntil: printed.day(doc.validUntil) }) : '' })
            : sourceText('{total} tutarındaki siparişiniz onaylandı; sipariş belgesi ektedir.', { total }),
          '',
          sourceText('İyi çalışmalar dileriz.'),
          issuer,
        ].join('\n'),
      }
    },
  }
  return [pdf, draft]
}

function readEmail(input: unknown): EmailDocumentInput {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const version = r.int('version', { required: true, min: 1 }) ?? 0
  // Adres, konu ve metin kuralları yazışma servisindedir (ADR-0024).
  const recipient = r.text('recipient', { required: true, max: 254 }) ?? ''
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const body = r.text('body', { required: true, max: 20_000 }) ?? ''
  r.done()
  return { id, version, recipient, subject, body }
}

export function sendingCommandHandlers(deps: SalesDeps) {
  const quotation: CommandHandlerRegistration<EmailDocumentInput, QuotationDetailDto> = {
    command: EmailQuotation,
    access: { permission: 'sales.quotation.write-message' },
    validate: readEmail,
    async handle({ id, version, ...message }, ctx) {
      let doc = await quotationDetail(deps, ctx, id)
      if (doc.status !== 'draft' && doc.status !== 'sent') throw new DomainError(sourceText('Yalnızca açık teklif müşteriye gönderilir.'))
      if (doc.version !== version) throw new ValidationError(sourceText('Teklif siz düzenlerken değişti; sayfayı yenileyin.'), [])
      if (doc.status === 'draft') {
        if (!(await ctx.can('sales.quotation.send'))) throw new AuthorizationError(sourceText('Taslak teklifi müşteriye gönderme yetkiniz yok.'))
        doc = await markSent(deps, ctx, id, version)
      }
      const { filename, data } = await pdfOf(deps, ctx, 'quotation', doc)
      await ctx.correspondence.send(QUOTATION_RESOURCE, id, { ...message, attachments: [{ name: filename, data }] })
      await ctx.activity.note(QUOTATION_RESOURCE, id, sourceText('Teklif {recipient} adresine e-postayla gönderildi.', { recipient: message.recipient }))
      ctx.audit.resource(QUOTATION_RESOURCE, id)
      return doc
    },
  }
  const order: CommandHandlerRegistration<EmailDocumentInput, SalesOrderDetailDto> = {
    command: EmailSalesOrder,
    access: { permission: 'sales.order.write-message' },
    validate: readEmail,
    async handle({ id, version, ...message }, ctx) {
      const doc = await orderDetail(deps, ctx, id)
      if (!CONFIRMED.includes(doc.status)) throw new DomainError(sourceText('Yalnızca onaylanmış sipariş müşteriye gönderilir.'))
      if (doc.version !== version) throw new ValidationError(sourceText('Sipariş siz düzenlerken değişti; sayfayı yenileyin.'), [])
      const { filename, data } = await pdfOf(deps, ctx, 'order', doc)
      await ctx.correspondence.send(ORDER_RESOURCE, id, { ...message, attachments: [{ name: filename, data }] })
      await ctx.activity.note(ORDER_RESOURCE, id, sourceText('Sipariş {recipient} adresine e-postayla gönderildi.', { recipient: message.recipient }))
      ctx.audit.resource(ORDER_RESOURCE, id)
      return doc
    },
  }
  return [quotation, order]
}
