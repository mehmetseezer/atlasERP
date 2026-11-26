import type { HttpContext } from '@adonisjs/core/http'
import HrExpense from '../models/hr_expense.ts'
import HrEmployee from '../models/hr_employee.ts'
import hrExpenseService from '../services/hr_expense_service.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { parsePagination, paginateQuery } from '../../../app/core/utils/pagination.ts'
import { sendCsvExport } from '../../../app/core/utils/export.ts'
import audit from '../../../app/core/audit/audit_service.ts'
import {
  isExpenseCategory,
  isExpenseStatus,
  EXPENSE_CATEGORY_DEFINITIONS,
  EXPENSE_STATUS_DEFINITIONS,
} from '../constants.ts'

export default class HrExpenseController {
  /**
   * 📋 Masraf Talepleri ve Harcama Listesi
   */
  async index({ view, request, response }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const rawStatus = request.input('status', 'all')
    const statusFilter = isExpenseStatus(rawStatus) || rawStatus === 'all' ? rawStatus : 'all'
    const rawCategory = request.input('category', 'all')
    const categoryFilter =
      isExpenseCategory(rawCategory) || rawCategory === 'all' ? rawCategory : 'all'

    let query = HrExpense.query().preload('employee').orderBy('id', 'desc')

    if (searchQuery) {
      query = query.where((q) => {
        q.whereILike('code', `%${searchQuery}%`)
          .orWhereILike('name', `%${searchQuery}%`)
          .orWhereILike('receipt_ref', `%${searchQuery}%`)
      })
    }

    if (statusFilter && statusFilter !== 'all') {
      query = query.where('status', statusFilter)
    }

    if (categoryFilter && categoryFilter !== 'all') {
      query = query.where('category', categoryFilter)
    }

    if (request.input('export') === 'csv') {
      const allExpenses = await query
      return sendCsvExport(
        response,
        'personel_masraflari',
        [
          { header: 'Kod', value: (e) => e.code },
          { header: 'Personel', value: (e) => e.employee?.name || '' },
          { header: 'Tarih', value: (e) => e.date },
          { header: 'Kategori', value: (e) => e.category },
          { header: 'Açıklama', value: (e) => e.name },
          { header: 'Tutar', value: (e) => Number(e.amount) || 0 },
          { header: 'Fiş No', value: (e) => e.receiptRef || '' },
          { header: 'Durum', value: (e) => e.status },
          { header: 'Onaylayan', value: (e) => e.approvedBy || '' },
        ],
        allExpenses
      )
    }

    const [paginatedExpenses, allFiltered, employees] = await Promise.all([
      paginateQuery(query.clone(), parsePagination(request)),
      query.clone(),
      HrEmployee.query().where('status', '!=', 'terminated').orderBy('name', 'asc'),
    ])

    const totalAmount = allFiltered.reduce((sum, e) => sum + Number(e.amount || 0), 0)
    const pendingCount = allFiltered.filter(
      (e) => e.status === 'draft' || e.status === 'submitted'
    ).length
    const approvedAmount = allFiltered
      .filter((e) => e.status === 'approved' || e.status === 'paid')
      .reduce((sum, e) => sum + Number(e.amount || 0), 0)

    return view.render('hr::expenses', {
      expenses: paginatedExpenses.data,
      pagination: paginatedExpenses.meta,
      employees,
      totalAmount,
      pendingCount,
      approvedAmount,
      searchQuery,
      statusFilter,
      categoryFilter,
      categories: EXPENSE_CATEGORY_DEFINITIONS,
      statuses: EXPENSE_STATUS_DEFINITIONS,
      today: new Date().toISOString().split('T')[0],
    })
  }

  /**
   * ➕ Yeni Masraf Kaydı Oluştur
   */
  async store({ request, response, session }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const date = request.input('date') || new Date().toISOString().split('T')[0]
    const rawCategory = request.input('category')
    const category = isExpenseCategory(rawCategory) ? rawCategory : 'other'
    const name = (request.input('name') || '').trim()
    const amount = Number(request.input('amount')) || 0
    const taxAmount = Number(request.input('tax_amount')) || 0
    const receiptRef = (request.input('receipt_ref') || '').trim() || null
    const notes = (request.input('notes') || '').trim() || null

    if (!employeeId || !name || amount <= 0) {
      session.flash('error', 'Lütfen personel, açıklama ve geçerli bir harcama tutarı giriniz.')
      return response.redirect().back()
    }

    const code = await generateSequence(HrExpense, {
      prefix: 'EXP',
      year: new Date().getFullYear(),
      padding: 4,
      column: 'code',
    })

    const expense = await HrExpense.create({
      code,
      employeeId,
      date,
      category,
      name,
      amount,
      taxAmount,
      receiptRef,
      status: 'submitted', // Direkt onaya gönderilsin
      notes,
    })

    await audit.log({
      module: 'hr',
      action: 'Masraf Fişi Girildi',
      summary: `[${expense.code}] "${expense.name}" (₺${expense.amount.toLocaleString('tr-TR')}) masraf talebi oluşturuldu.`,
      entityType: 'hr_expense',
      entityId: expense.id,
    })

    session.flash('success', `[${expense.code}] Masraf talebi onay için iletildi.`)
    return response.redirect('/hr/expenses')
  }

  /**
   * ✅ Masrafı Onayla
   */
  async approve({ params, response, session, auth }: HttpContext) {
    const expenseId = Number(params.id)
    const expense = expenseId ? await HrExpense.find(expenseId) : null
    if (expense && expense.status !== 'paid') {
      const approver = auth.user?.fullName || auth.user?.email || 'İK Yöneticisi'
      expense.status = 'approved'
      expense.approvedBy = approver
      await expense.save()

      await audit.log({
        module: 'hr',
        action: 'Masraf Onaylandı',
        summary: `[${expense.code}] "${expense.name}" masrafı (${approver}) tarafından onaylandı.`,
        entityType: 'hr_expense',
        entityId: expense.id,
      })

      session.flash('success', `[${expense.code}] Masraf talebi onaylandı.`)
    }
    return response.redirect().back()
  }

  /**
   * ❌ Masrafı Reddet
   */
  async reject({ params, response, session, auth }: HttpContext) {
    const expenseId = Number(params.id)
    const expense = expenseId ? await HrExpense.find(expenseId) : null
    if (expense && expense.status !== 'paid') {
      const reviewer = auth.user?.fullName || auth.user?.email || 'İK Yöneticisi'
      expense.status = 'rejected'
      expense.approvedBy = reviewer
      await expense.save()

      await audit.log({
        module: 'hr',
        action: 'Masraf Reddedildi',
        summary: `[${expense.code}] "${expense.name}" masrafı (${reviewer}) tarafından reddedildi.`,
        entityType: 'hr_expense',
        entityId: expense.id,
      })

      session.flash('warning', `[${expense.code}] Masraf talebi reddedildi.`)
    }
    return response.redirect().back()
  }

  /**
   * 🧾 Onaylı Masrafı Satış Siparişine Yansıt (Re-invoicing)
   */
  async reinvoice({ params, request, response, session }: HttpContext) {
    try {
      const targetSalesOrderId = Number(request.input('sales_order_id')) || undefined
      const { expense, salesOrder } = await hrExpenseService.reinvoiceExpenseToSalesOrder(
        Number(params.id),
        targetSalesOrderId
      )

      await audit.log({
        module: 'hr',
        action: 'Masraf Satış Siparişine Yansıtıldı',
        summary: `[${expense.code}] masrafı [${salesOrder.ref}] satış siparişine faturalandırılabilir satır olarak eklendi.`,
        entityType: 'hr_expense',
        entityId: expense.id,
      })

      session.flash(
        'success',
        `[${expense.code}] masrafı [${salesOrder.ref}] satış siparişine yansıtıldı.`
      )
    } catch (error) {
      session.flash('error', error instanceof Error ? error.message : 'Masraf yansıtılamadı.')
    }
    return response.redirect().back()
  }

  /**
   * 💳 Masrafı Öde
   */
  async pay({ params, response, session }: HttpContext) {
    const expenseId = Number(params.id)
    const expense = expenseId ? await HrExpense.find(expenseId) : null
    if (expense) {
      expense.status = 'paid'
      await expense.save()

      await audit.log({
        module: 'hr',
        action: 'Masraf Ödendi',
        summary: `[${expense.code}] "${expense.name}" masrafı ödendi olarak işaretlendi.`,
        entityType: 'hr_expense',
        entityId: expense.id,
      })

      session.flash('success', `[${expense.code}] Masraf ödemesi tamamlandı.`)
    }
    return response.redirect().back()
  }

  /**
   * 🗑️ Masrafı Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const expenseId = Number(params.id)
    const expense = expenseId ? await HrExpense.find(expenseId) : null
    if (expense) {
      const code = expense.code
      await expense.delete()

      await audit.log({
        module: 'hr',
        action: 'Masraf Silindi',
        summary: `[${code}] masraf kaydı silindi.`,
        entityType: 'hr_expense',
        entityId: expenseId,
      })

      session.flash('success', `[${code}] Masraf silindi.`)
    }
    return response.redirect().back()
  }
}
