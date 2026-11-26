import Invoice from '../models/invoice.ts'
import currencyService from '../../base/services/currency_service.ts'
import {
  paginateQuery,
  type PaginationMeta,
  type PaginationOptions,
} from '../../../app/core/utils/pagination.ts'
import type { InvoiceType } from '../constants.ts'

export interface InvoiceListFilter {
  type: InvoiceType
  searchQuery?: string
  statusFilter?: string
  pagination: PaginationOptions
}

export interface InvoiceListItemDto {
  id: number
  ref: string
  type: InvoiceType
  contact: string
  date: string
  dueDate: string
  sourceDocument: string
  total: number
  totalCurrency: number
  currencyCode: string
  currencySymbol: string
  currencyPosition: string
  currencyRate: number
  paid: number
  residual: number
  status: string
  paymentState: string
}

/**
 * Application service for standardized Invoice & Vendor Bill listing queries and DTO mapping.
 * Eliminates duplicated query/formatting logic between customer invoices and vendor bills.
 */
class InvoiceApplicationService {
  async listInvoices(
    filter: InvoiceListFilter
  ): Promise<{ items: InvoiceListItemDto[]; pagination: PaginationMeta }> {
    let query = Invoice.query()
      .where('type', filter.type)
      .preload('contact')
      .preload('currency')
      .preload('lines')
      .orderBy('id', 'desc')

    const searchQuery = (filter.searchQuery || '').trim()
    if (searchQuery) {
      query = query.where((builder) => {
        builder
          .whereILike('ref', `%${searchQuery}%`)
          .orWhereILike('source_document', `%${searchQuery}%`)
          .orWhereHas('contact', (cQuery) => {
            cQuery
              .whereILike('name', `%${searchQuery}%`)
              .orWhereILike('company', `%${searchQuery}%`)
          })
      })
    }

    switch (filter.statusFilter) {
      case 'draft':
        query = query.where('status', 'draft')
        break
      case 'not_paid':
        query = query.where('status', 'posted').where('payment_state', '!=', 'paid')
        break
      case 'paid':
        query = query.where('payment_state', 'paid')
        break
      case 'cancelled':
        query = query.where('status', 'cancelled')
        break
      default:
        break
    }

    const [paginated, baseCurrency] = await Promise.all([
      paginateQuery(query, filter.pagination),
      currencyService.getBaseCurrency(),
    ])

    const items: InvoiceListItemDto[] = paginated.data.map((inv) => {
      const curr = inv.currency || baseCurrency
      return {
        id: inv.id,
        ref: inv.ref,
        type: inv.type,
        contact: inv.contact
          ? inv.contact.company
            ? `${inv.contact.name} (${inv.contact.company})`
            : inv.contact.name
          : '—',
        date: inv.invoiceDate,
        dueDate: inv.dueDate || '—',
        sourceDocument: inv.sourceDocument || '—',
        total: Number(inv.totalAmount) || 0,
        totalCurrency: Number(inv.amountTotalCurrency) || Number(inv.totalAmount) || 0,
        currencyCode: curr.code,
        currencySymbol: curr.symbol,
        currencyPosition: curr.position,
        currencyRate: Number(inv.currencyRate) || Number(curr.rate) || 1.0,
        paid: Number(inv.amountPaid) || 0,
        residual: Number(inv.amountResidual) || 0,
        status: inv.status,
        paymentState: inv.paymentState,
      }
    })

    return { items, pagination: paginated.meta }
  }
}

export const invoiceApplicationService = new InvoiceApplicationService()
export default invoiceApplicationService
