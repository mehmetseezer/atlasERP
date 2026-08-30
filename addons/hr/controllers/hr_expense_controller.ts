import type { HttpContext } from '@adonisjs/core/http'
import HrExpense from '../models/hr_expense.ts'
import HrEmployee from '../models/hr_employee.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export default class HrExpenseController {
  /**
   * 📋 Masraf Talepleri ve Harcama Listesi
   */
  async index({ view, request }: HttpContext) {
    const searchQuery = (request.input('q') || '').trim()
    const statusFilter = request.input('status', 'all')
    const categoryFilter = request.input('category', 'all')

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

    const [expenses, employees] = await Promise.all([
      query,
      HrEmployee.query().where('status', '!=', 'terminated').orderBy('name', 'asc'),
    ])

    const totalAmount = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0)
    const pendingCount = expenses.filter((e) => e.status === 'draft' || e.status === 'submitted').length
    const approvedAmount = expenses
      .filter((e) => e.status === 'approved' || e.status === 'paid')
      .reduce((sum, e) => sum + Number(e.amount || 0), 0)

    return view.render('hr::expenses', {
      expenses,
      employees,
      totalAmount,
      pendingCount,
      approvedAmount,
      searchQuery,
      statusFilter,
      categoryFilter,
      today: new Date().toISOString().split('T')[0],
    })
  }

  /**
   * ➕ Yeni Masraf Kaydı Oluştur
   */
  async store({ request, response, session }: HttpContext) {
    const employeeId = Number(request.input('employee_id'))
    const date = request.input('date') || new Date().toISOString().split('T')[0]
    const category = request.input('category') || 'other'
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

    session.flash('success', `[${expense.code}] masraf talebi başarıyla onaya sunuldu.`)
    return response.redirect('/hr/expenses')
  }

  /**
   * ✅ Masrafı Onayla
   */
  async approve({ params, response, session }: HttpContext) {
    const expense = await HrExpense.find(params.id)
    if (!expense) {
      session.flash('error', 'Masraf kaydı bulunamadı.')
      return response.redirect().back()
    }

    expense.status = 'approved'
    expense.approvedBy = 'Yönetici Onayı'
    await expense.save()

    await audit.log({
      module: 'hr',
      action: 'Masraf Onaylandı',
      summary: `[${expense.code}] "${expense.name}" harcama talebi onaylandı.`,
      entityType: 'hr_expense',
      entityId: expense.id,
    })

    session.flash('success', `[${expense.code}] masraf talebi onaylandı.`)
    return response.redirect().back()
  }

  /**
   * 💳 Masrafı Ödendi Olarak İşle
   */
  async pay({ params, response, session }: HttpContext) {
    const expense = await HrExpense.find(params.id)
    if (!expense) {
      session.flash('error', 'Masraf kaydı bulunamadı.')
      return response.redirect().back()
    }

    expense.status = 'paid'
    await expense.save()

    await audit.log({
      module: 'hr',
      action: 'Masraf Ödendi',
      summary: `[${expense.code}] "${expense.name}" personele ödendi olarak kapatıldı.`,
      entityType: 'hr_expense',
      entityId: expense.id,
    })

    session.flash('success', `[${expense.code}] masrafı ödendi olarak işaretlendi.`)
    return response.redirect().back()
  }

  /**
   * 🗑️ Masrafı Sil
   */
  async destroy({ params, response, session }: HttpContext) {
    const expense = await HrExpense.find(params.id)
    if (expense) {
      await expense.delete()
      session.flash('success', 'Masraf kaydı silindi.')
    }
    return response.redirect().back()
  }
}
