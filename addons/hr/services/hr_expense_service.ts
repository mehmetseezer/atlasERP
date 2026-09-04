import HrExpense from '../models/hr_expense.ts'
import SalesOrder from '../../sales/models/sales_order.ts'
import SalesOrderLine from '../../sales/models/sales_order_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import db from '@adonisjs/lucid/services/db'
import { roundMoney } from '../../../app/utils/money.ts'

export interface ReinvoiceExpenseResult {
  expense: HrExpense
  salesOrder: SalesOrder
  orderLine: SalesOrderLine
}

export class HrExpenseService {
  /**
   * 🧾 Çalışan Masrafını Satış Siparişine Kalem Olarak Yansıtma (Odoo Expense Re-invoicing)
   */
  async reinvoiceExpenseToSalesOrder(
    expenseId: number,
    targetSalesOrderId?: number
  ): Promise<ReinvoiceExpenseResult> {
    const expense = await HrExpense.find(expenseId)
    if (!expense) {
      throw new Error('Masraf kaydı bulunamadı.')
    }

    if (expense.status !== 'approved' && expense.status !== 'paid') {
      throw new Error('Sadece onaylanmış masraflar satış siparişine faturalandırılabilir.')
    }

    if (expense.isInvoiced) {
      throw new Error('Bu masraf kaydı daha önce satış siparişine faturalandırılmıştır.')
    }

    const salesOrderId = targetSalesOrderId || expense.salesOrderId
    if (!salesOrderId) {
      throw new Error('Yansıtılacak satış siparişi bulunamadı.')
    }

    const salesOrder = await SalesOrder.query().where('id', salesOrderId).preload('lines').first()
    if (!salesOrder) {
      throw new Error('Belirtilen satış siparişi bulunamadı.')
    }

    // Hizmet veya masraf yansıtma amaçlı ürün
    let expenseProduct = await ProductTemplate.query().where('type', 'service').first()
    if (!expenseProduct) {
      expenseProduct = await ProductTemplate.first()
    }
    if (!expenseProduct) {
      // Varsayılan Masraf Yansıtma Hizmeti oluştur
      expenseProduct = await ProductTemplate.create({
        name: 'Masraf Yansıtma / Expense Reimbursement',
        type: 'service',
        listPrice: 0,
        standardPrice: 0,
        canBeSold: true,
        canBePurchased: false,
      })
    }

    const amount = roundMoney(Number(expense.amount) || 0)

    // Siparişe yeni satır ekle
    const orderLine = await SalesOrderLine.create({
      salesOrderId: salesOrder.id,
      productId: expenseProduct.id,
      productName: `[Masraf] ${expense.name} (${expense.code})`,
      qty: 1,
      qtyDelivered: 1,
      qtyInvoiced: 0,
      invoiceStatus: 'to_invoice',
      unitPrice: amount,
      subtotal: amount,
    })

    // Sipariş toplamını güncelle
    salesOrder.totalAmount = roundMoney(Number(salesOrder.totalAmount || 0) + amount)
    await salesOrder.save()

    // Masrafı güncelle
    expense.isBillable = true
    expense.isInvoiced = true
    expense.salesOrderId = salesOrder.id
    if (salesOrder.contactId && !expense.contactId) {
      expense.contactId = salesOrder.contactId
    }
    await expense.save()

    return {
      expense,
      salesOrder,
      orderLine,
    }
  }
}

export const hrExpenseService = new HrExpenseService()
export default hrExpenseService
