/**
 * Sipariş ve teklif isteğinin PDF'i ve tedarikçiye e-postayla gönderilmesi (ADR-0072). İleti kaydın yazışmasına düşer
 * (ADR-0024); gönderilen sipariş "iletildi", gönderilen taslak teklif isteği "gönderildi" olur.
 */
import { AuthorizationError, DomainError, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type PrintDocument, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  EmailPurchaseOrder,
  EmailRfq,
  GetPurchaseOrderEmailDraft,
  GetPurchaseOrderPdf,
  GetRfqEmailDraft,
  GetRfqPdf,
  type PurchaseOrderDetailDto,
  type PurchaseOrderEmailDraftDto,
  type PurchasePdfDto,
  type RfqDetailDto,
  type RfqEmailDraftDto,
} from '../contracts/index.ts'
import { ORDER_RESOURCE, O_READ, type PurchaseDeps } from './deps.ts'
import { printed } from './format.ts'
import { orderDetail } from './orders.ts'
import type { CompanyRef, SupplierRef } from './ports/catalog.ts'
import { RFQ_CREATE, RFQ_READ, RFQ_RESOURCE, markRfqSent, rfqDetail } from './rfqs.ts'

type Ctx = Omit<HandlerContext, 'publish'>
const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Tedarikçiye yalnızca onaylanmış siparişin belgesi gider. */
const SENDABLE: readonly string[] = ['confirmed', 'done']

function issuer(company: CompanyRef, logo: PrintDocument['issuer']['logo']): PrintDocument['issuer'] {
  const taxed = [company.taxOffice, company.taxNumber].filter(Boolean).join(' ')
  return {
    name: company.legalName,
    ...(logo ? { logo } : {}),
    lines: [
      company.address,
      [company.phone, company.email].filter(Boolean).join(' · '),
      taxed && sourceText('Vergi dairesi / no: {taxed}', { taxed }),
      company.mersisNo && sourceText('MERSİS no: {mersisNo}', { mersisNo: company.mersisNo }),
    ],
  }
}

const supplierParty = (supplier: SupplierRef | undefined, name: string, personId: string | null) => ({
  title: sourceText('Tedarikçi'),
  name: supplier?.name ?? name,
  lines: [
    supplier?.people.find((p) => p.id === personId)?.name ?? '',
    supplier?.address ?? '',
    supplier?.taxNumber ? sourceText('Vergi no: {taxNumber}', { taxNumber: supplier.taxNumber }) : '',
  ],
})

async function orderPdf(deps: PurchaseDeps, ctx: Ctx, o: PurchaseOrderDetailDto): Promise<PurchasePdfDto> {
  if (!o.lines.length) throw new DomainError(__('Satırı olmayan siparişin PDF çıktısı alınmaz.'))
  const [company, logo, supplier, units, terms, warehouses] = await Promise.all([
    deps.refs.company(),
    deps.refs.logo(),
    deps.partners.get(o.supplierId),
    deps.products.units(),
    deps.refs.paymentTerms(),
    deps.modules.has('stock') ? deps.warehouses.list() : [],
  ])
  const unit = new Map(units.map((u) => [u.code, u.name]))
  const warehouse = warehouses.find((w) => w.id === o.warehouseId)
  const discounted = o.lines.some((l) => Number(l.discount) > 0)
  // Satırların günü farklıysa her satırın kendi günü yazılır.
  const dated = o.lines.some((l) => l.expectedDate && l.expectedDate !== o.expectedDate)
  const t = o.totals
  return {
    filename: `${o.number}.pdf`,
    data: await ctx.documents.pdf({
      title: sourceText('Satın alma siparişi'),
      number: o.number,
      issuer: issuer(company, logo),
      parties: [
        supplierParty(supplier, o.supplierName, o.contactPersonId),
        { title: sourceText('Teslim yeri'), name: warehouse?.name ?? company.legalName, lines: [warehouse?.address || company.address] },
      ],
      facts: [
        { label: sourceText('Tarih'), value: printed.day(o.orderDate) },
        { label: sourceText('İstenen teslim'), value: printed.day(o.promisedDate || o.expectedDate) },
        { label: sourceText('Ödeme koşulu'), value: terms.find((x) => x.id === o.paymentTermId)?.name ?? '' },
        { label: sourceText('Teslim koşulu'), value: o.incoterm ?? '' },
        { label: sourceText('Referansınız'), value: o.supplierRef },
        { label: sourceText('Para birimi'), value: o.currencyCode },
      ].filter((f) => f.value),
      table: {
        columns: [
          { label: sourceText('Kod') },
          { label: sourceText('Açıklama'), fill: true },
          ...(dated ? [{ label: sourceText('Teslim') }] : []),
          { label: sourceText('Miktar'), align: 'right' },
          { label: sourceText('Birim fiyat'), align: 'right' },
          ...(discounted ? [{ label: sourceText('İskonto'), align: 'right' as const }] : []),
          { label: sourceText('Tutar'), align: 'right' },
        ],
        rows: o.lines.map((l) => ({
          cells: [
            // Tedarikçi kendi ürün kodunu tanır; yoksa bizim kodumuz yazılır.
            l.supplierProductCode || l.variantCode,
            l.description,
            ...(dated ? [printed.day(l.expectedDate || o.expectedDate)] : []),
            `${printed.qty(l.qtyOrdered)} ${unit.get(l.uomCode) ?? l.uomCode}`,
            printed.price(l.unitPrice),
            ...(discounted ? [Number(l.discount) > 0 ? `%${printed.qty(l.discount)}` : ''] : []),
            printed.money(l.subtotal),
          ],
        })),
      },
      totals: [
        ...(Number(t.discount) > 0 ? [{ label: sourceText('İskonto'), value: printed.money(t.discount) }] : []),
        { label: sourceText('Matrah'), value: printed.money(t.subtotal) },
        { label: sourceText('KDV'), value: printed.money(t.tax) },
        ...(Number(t.withholding) > 0 ? [{ label: sourceText('KDV tevkifatı'), value: `−${printed.money(t.withholding)}` }] : []),
        { label: sourceText('Genel toplam ({currencyCode})', { currencyCode: o.currencyCode }), value: printed.money(t.total), strong: true },
      ],
      ...(o.notesSupplier ? { notes: [{ title: sourceText('Not'), text: o.notesSupplier }] } : {}),
    }),
  }
}

/** Tedarikçiye giden istek fiyatsızdır: tahmini fiyat ve öbür tedarikçiler yazılmaz. */
async function rfqPdf(deps: PurchaseDeps, ctx: Ctx, r: RfqDetailDto, supplierId: string): Promise<PurchasePdfDto> {
  if (!r.supplierIds.includes(supplierId)) throw new ValidationError(__('Geçersiz girdi'), [{ path: 'supplierId', message: __('bu tedarikçiden teklif istenmedi') }])
  const [company, logo, supplier, units] = await Promise.all([deps.refs.company(), deps.refs.logo(), deps.partners.get(supplierId), deps.products.units()])
  const unit = new Map(units.map((u) => [u.code, u.name]))
  return {
    filename: `${r.number}.pdf`,
    data: await ctx.documents.pdf({
      title: sourceText('Teklif isteği'),
      number: r.number,
      issuer: issuer(company, logo),
      parties: [supplierParty(supplier, '', supplier?.people.find((p) => p.isPrimary)?.id ?? null)],
      facts: [
        { label: sourceText('Tarih'), value: printed.day((r.sentAt || r.createdAt).slice(0, 10)) },
        { label: sourceText('Son teklif günü'), value: printed.day(r.deadline) },
        { label: sourceText('Para birimi'), value: r.currencyCode },
      ].filter((f) => f.value),
      table: {
        columns: [
          { label: sourceText('Kod') },
          { label: sourceText('Açıklama'), fill: true },
          { label: sourceText('Miktar'), align: 'right' },
          { label: sourceText('Birim fiyatınız'), align: 'right' },
        ],
        rows: r.lines.map((l) => ({ cells: [l.variantCode, l.description, `${printed.qty(l.qty)} ${unit.get(l.uomCode) ?? l.uomCode}`, ''] })),
      },
      ...(r.termsText ? { notes: [{ title: sourceText('Koşullar'), text: r.termsText }] } : {}),
    }),
  }
}

const readId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function sendingQueryHandlers(deps: PurchaseDeps) {
  const pdf: QueryHandlerRegistration<{ id: string }, PurchasePdfDto> = {
    query: GetPurchaseOrderPdf,
    access: O_READ,
    validate: readId,
    handle: async ({ id }, ctx) => orderPdf(deps, ctx, await orderDetail(deps, ctx, id)),
  }
  const requestPdf: QueryHandlerRegistration<{ id: string; supplierId: string }, PurchasePdfDto> = {
    query: GetRfqPdf,
    access: RFQ_READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const supplierId = r.text('supplierId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id, supplierId }
    },
    handle: async ({ id, supplierId }, ctx) => rfqPdf(deps, ctx, await rfqDetail(deps, id), supplierId),
  }
  const draft: QueryHandlerRegistration<{ id: string }, PurchaseOrderEmailDraftDto> = {
    query: GetPurchaseOrderEmailDraft,
    access: O_READ,
    validate: readId,
    async handle({ id }, ctx) {
      const o = await orderDetail(deps, ctx, id)
      const [supplier, company] = await Promise.all([deps.partners.get(o.supplierId), deps.refs.company()])
      const person = supplier?.people.find((p) => p.id === o.contactPersonId)
      const from = company.tradeName || company.legalName
      const due = o.promisedDate || o.expectedDate
      return {
        canSend: ctx.correspondence.canSend,
        recipient: person?.email || supplier?.email || '',
        subject: sourceText('Satın alma siparişi {number} · {company}', { number: o.number, company: from }),
        body: [
          person ? sourceText('Sayın {name},', { name: person.name }) : sourceText('Merhaba,'),
          '',
          sourceText('{number} numaralı siparişimiz ektedir.', { number: o.number }),
          due
            ? sourceText('Malı {date} tarihinde bekliyoruz. Siparişi ve teslim gününü bu iletiyi yanıtlayarak teyit etmenizi rica ederiz.', { date: printed.day(due) })
            : sourceText('Siparişi ve teslim gününü bu iletiyi yanıtlayarak teyit etmenizi rica ederiz.'),
          '',
          sourceText('İyi çalışmalar dileriz.'),
          from,
        ].join('\n'),
      }
    },
  }
  const requestDraft: QueryHandlerRegistration<{ id: string }, RfqEmailDraftDto> = {
    query: GetRfqEmailDraft,
    access: RFQ_READ,
    validate: readId,
    async handle({ id }, ctx) {
      const r = await rfqDetail(deps, id)
      const [company, suppliers] = await Promise.all([deps.refs.company(), Promise.all(r.supplierIds.map((s) => deps.partners.get(s)))])
      const from = company.tradeName || company.legalName
      return {
        canSend: ctx.correspondence.canSend,
        subject: sourceText('Teklif isteği {number} · {company}', { number: r.number, company: from }),
        body: [
          sourceText('Merhaba,'),
          '',
          sourceText('Ekteki ürünler için fiyat ve teslim sürenizi rica ederiz.'),
          ...(r.deadline ? [sourceText('Teklifinizi en geç {date} tarihine kadar bu iletiyi yanıtlayarak gönderebilirsiniz.', { date: printed.day(r.deadline) })] : []),
          '',
          sourceText('İyi çalışmalar dileriz.'),
          from,
        ].join('\n'),
        suppliers: r.supplierIds.map((supplierId, i) => {
          const s = suppliers[i]
          return {
            supplierId,
            name: s?.name ?? r.supplierNames[i] ?? '',
            email: s?.people.find((p) => p.isPrimary)?.email || s?.email || '',
            mailed: r.mailedSupplierIds.includes(supplierId),
            hasBid: r.bids.some((b) => b.supplierId === supplierId),
          }
        }),
      }
    },
  }
  return [pdf, requestPdf, draft, requestDraft]
}

export function sendingCommandHandlers(deps: PurchaseDeps) {
  const order: CommandHandlerRegistration<{ id: string; version: number; recipient: string; subject: string; body: string }, PurchaseOrderDetailDto> = {
    command: EmailPurchaseOrder,
    access: { permission: 'purchase.order.write-message' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      // Adres, konu ve metin kuralları yazışma servisindedir (ADR-0024).
      const recipient = r.text('recipient', { required: true, max: 254 }) ?? ''
      const subject = r.text('subject', { required: true, max: 200 }) ?? ''
      const body = r.text('body', { required: true, max: 20_000 }) ?? ''
      r.done()
      return { id, version, recipient, subject, body }
    },
    async handle({ id, version, ...message }, ctx) {
      const o = await orderDetail(deps, ctx, id)
      if (!SENDABLE.includes(o.status)) throw new DomainError(__('Yalnızca onaylanmış sipariş tedarikçiye gönderilir.'))
      const { filename, data } = await orderPdf(deps, ctx, o)
      const now = ctx.now().toISOString()
      // İlk iletim günü korunur: teyit süresi ondan sayılır.
      await deps.t.orders.updateVersioned({ id }, version, { sent_at: o.sentAt || now, sent_to: message.recipient, updated_at: now })
      await ctx.correspondence.send(ORDER_RESOURCE, id, { ...message, attachments: [{ name: filename, data }] })
      await ctx.activity.note(ORDER_RESOURCE, id, sourceText('Sipariş {recipient} adresine e-postayla gönderildi.', { recipient: message.recipient }))
      ctx.audit.resource(ORDER_RESOURCE, id, { sent: { before: o.sentAt, after: o.sentAt || now } })
      return orderDetail(deps, ctx, id)
    },
  }

  const request: CommandHandlerRegistration<
    { id: string; version: number; subject: string; body: string; recipients: ReadonlyArray<{ supplierId: string; email: string }> },
    RfqDetailDto
  > = {
    command: EmailRfq,
    access: { permission: 'purchase.rfq.write-message' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const subject = r.text('subject', { required: true, max: 200 }) ?? ''
      const body = r.text('body', { required: true, max: 20_000 }) ?? ''
      const raw = (input as { recipients?: unknown } | null)?.recipients
      const recipients: Array<{ supplierId: string; email: string }> = []
      if (!Array.isArray(raw) || !raw.length) r.issues.push({ path: 'recipients', message: __('en az bir tedarikçi seçin') })
      else
        for (const [i, item] of raw.entries()) {
          const l = new InputReader(item)
          const supplierId = l.text('supplierId', { required: true, pattern: ID }) ?? ''
          const email = l.text('email', { required: true, max: 254, pattern: MAIL, patternMessage: __('geçerli bir e-posta adresi girin') }) ?? ''
          r.absorb(`recipients.${i}`, l)
          recipients.push({ supplierId, email })
        }
      r.done()
      return { id, version, subject, body, recipients }
    },
    async handle({ id, version, subject, body, recipients }, ctx) {
      let r = await rfqDetail(deps, id)
      if (!['draft', 'sent', 'bids_received'].includes(r.status)) throw new DomainError(__('Sonuçlanmış teklif isteği gönderilemez.'))
      if (r.status === 'draft') {
        if (!(await ctx.can(RFQ_CREATE.permission))) throw new AuthorizationError(__('Taslak teklif isteğini gönderme yetkiniz yok.'))
        await markRfqSent(deps, ctx, id, version)
        r = await rfqDetail(deps, id)
      } else await deps.t.rfqs.updateVersioned({ id }, version, { updated_at: ctx.now().toISOString() })
      for (const { supplierId, email } of recipients) {
        const { filename, data } = await rfqPdf(deps, ctx, r, supplierId)
        await ctx.correspondence.send(RFQ_RESOURCE, id, { recipient: email, subject, body, attachments: [{ name: filename, data }] })
      }
      await deps.t.rfqs.update({ id }, { mailed_supplier_ids: JSON.stringify([...new Set([...r.mailedSupplierIds, ...recipients.map((x) => x.supplierId)])]) })
      await ctx.activity.note(RFQ_RESOURCE, id, sourceText('Teklif isteği e-postayla gönderildi: {recipients}', { recipients: recipients.map((x) => x.email).join(', ') }))
      ctx.audit.resource(RFQ_RESOURCE, id)
      return rfqDetail(deps, id)
    },
  }
  return [order, request]
}
