import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import Project from '../models/project.ts'
import ProjectTask from '../models/project_task.ts'
import ProjectTimesheet from '../models/project_timesheet.ts'
import ProjectContract, { type ContractBillingMethod } from '../models/project_contract.ts'
import ProjectResourceBooking, {
  type ResourceBookingType,
} from '../models/project_resource_booking.ts'
import ProjectExpense, { type ProjectExpenseCategory } from '../models/project_expense.ts'
import ProjectActual from '../models/project_actual.ts'
import ProjectMilestone from '../models/project_milestone.ts'
import Contact from '../../contacts/models/contact.ts'
import HrEmployee from '../../hr/models/hr_employee.ts'
import Invoice from '../../invoicing/models/invoice.ts'
import InvoiceLine from '../../invoicing/models/invoice_line.ts'
import ProductTemplate from '../../product/models/product_template.ts'
import { generateSequence } from '../../../app/utils/sequence.ts'
import { roundMoney } from '../../../app/utils/money.ts'
import { SYSTEM_DEFAULTS } from '../../base/constants.ts'
import { isTaskStage, type TaskStage } from '../constants.ts'
import projectEnterpriseService from './project_enterprise_service.ts'

export class ProjectOperationsService {
  /**
   * 1. Dynamics 365 Project Operations Executive Cockpit (/)
   */
  async getDashboardWorkspace(companyId: number) {
    const [analytics, contracts, actuals, pendingTimeCount, pendingExpenseCount, milestones] =
      await Promise.all([
        projectEnterpriseService.getAnalyticsWorkspace(companyId),
        ProjectContract.query().preload('project').preload('customer').orderBy('id', 'desc'),
        ProjectActual.query().orderBy('id', 'desc').limit(100),
        ProjectTimesheet.query().where('approval_status', 'submitted').count('* as total').first(),
        ProjectExpense.query().where('approval_status', 'submitted').count('* as total').first(),
        ProjectMilestone.query()
          .whereIn('status', ['planned', 'in_progress', 'ready_to_bill'])
          .preload('project')
          .orderBy('due_date', 'asc')
          .limit(8),
      ])

    const pendingApprovals =
      Number(pendingTimeCount?.$extras?.total || 0) +
      Number(pendingExpenseCount?.$extras?.total || 0)

    const unbilledSalesTotal = actuals
      .filter(
        (a) => a.transactionType === 'unbilled_sales' && a.billingStatus === 'ready_to_invoice'
      )
      .reduce((s, a) => s + Number(a.amount || 0), 0)

    const activeContractValue = contracts
      .filter((c) => c.status === 'active')
      .reduce((s, c) => s + Number(c.contractValue || 0), 0)

    return {
      ...analytics,
      pendingApprovals,
      unbilledSalesTotal: roundMoney(unbilledSalesTotal),
      activeContractValue: roundMoney(activeContractValue),
      activeContractCount: contracts.filter((c) => c.status === 'active').length,
      upcomingMilestones: milestones,
    }
  }

  /**
   * 2. Time Entries (msdyn_timeentry)
   */
  async getTimeEntriesWorkspace(filters: { projectId?: number | null; status?: string }) {
    const query = ProjectTimesheet.query()
      .preload('project')
      .preload('task')
      .preload('employee')
      .orderBy('date', 'desc')
      .orderBy('id', 'desc')

    if (filters.projectId) query.where('project_id', filters.projectId)

    const all = await query
    const [projects, employees, tasks] = await Promise.all([
      Project.query().orderBy('name', 'asc'),
      HrEmployee.query().where('status', '!=', 'inactive').orderBy('name', 'asc'),
      ProjectTask.query().orderBy('title', 'asc').limit(200),
    ])

    const counts = {
      all: all.length,
      submitted: all.filter((t) => (t.approvalStatus || 'submitted') === 'submitted').length,
      approved: all.filter((t) => t.approvalStatus === 'approved').length,
      invoiced: all.filter((t) => t.approvalStatus === 'invoiced').length,
      rejected: all.filter((t) => t.approvalStatus === 'rejected').length,
    }

    const totalHours = roundMoney(all.reduce((s, t) => s + Number(t.hours || 0), 0))
    const chargeableHours = roundMoney(
      all
        .filter((t) => (t.billingType || 'chargeable') === 'chargeable')
        .reduce((s, t) => s + Number(t.hours || 0), 0)
    )

    const activeStatus = filters.status && filters.status !== 'all' ? filters.status : 'all'
    const entries =
      activeStatus === 'all'
        ? all
        : all.filter((t) => (t.approvalStatus || 'submitted') === activeStatus)

    return {
      entries,
      projects,
      employees,
      tasks,
      counts,
      totalHours,
      chargeableHours,
      activeStatus,
      selectedProjectId: filters.projectId || null,
    }
  }

  async createTimeEntry(
    companyId: number,
    payload: {
      projectId: number
      taskId?: number | null
      employeeId?: number | null
      date: string
      hours: number
      billingType: 'chargeable' | 'non_chargeable'
      description?: string | null
    }
  ) {
    const settings = await projectEnterpriseService.getOrCreateSettings(companyId)
    const billRate = Number(settings.defaultHourlyRate || 1250)
    const costRate = roundMoney(billRate * 0.52)

    const entry = await ProjectTimesheet.create({
      projectId: payload.projectId,
      taskId: payload.taskId || null,
      employeeId: payload.employeeId || null,
      date: payload.date || DateTime.now().toISODate() || '2026-01-01',
      hours: Math.max(0.25, roundMoney(payload.hours)),
      billingType: payload.billingType || 'chargeable',
      approvalStatus: 'submitted',
      costRate,
      billRate,
      description: payload.description || null,
    })

    if (entry.taskId) {
      const task = await ProjectTask.find(entry.taskId)
      if (task) {
        const sumRow = await db
          .from('project_timesheets')
          .where('task_id', task.id)
          .sum('hours as total')
        task.spentHours = roundMoney(Number(sumRow[0]?.total ?? 0))
        await task.save()
      }
    }

    return entry
  }

  /**
   * 3. Project Expenses (msdyn_expense)
   */
  async getExpensesWorkspace(statusFilter: string) {
    const all = await ProjectExpense.query()
      .preload('project')
      .preload('employee')
      .orderBy('expense_date', 'desc')
      .orderBy('id', 'desc')

    const [projects, employees] = await Promise.all([
      Project.query().orderBy('name', 'asc'),
      HrEmployee.query().where('status', '!=', 'inactive').orderBy('name', 'asc'),
    ])

    const counts = {
      all: all.length,
      submitted: all.filter((e) => e.approvalStatus === 'submitted').length,
      approved: all.filter((e) => e.approvalStatus === 'approved').length,
      invoiced: all.filter((e) => e.approvalStatus === 'invoiced').length,
      rejected: all.filter((e) => e.approvalStatus === 'rejected').length,
    }

    const totalAmount = roundMoney(all.reduce((s, e) => s + Number(e.amount || 0), 0))
    const billableAmount = roundMoney(
      all.filter((e) => e.isBillable).reduce((s, e) => s + Number(e.amount || 0), 0)
    )

    const activeStatus = statusFilter && statusFilter !== 'all' ? statusFilter : 'all'
    const expenses =
      activeStatus === 'all' ? all : all.filter((e) => e.approvalStatus === activeStatus)

    return { expenses, projects, employees, counts, totalAmount, billableAmount, activeStatus }
  }

  async createExpense(payload: {
    projectId: number
    employeeId?: number | null
    category: ProjectExpenseCategory
    expenseDate: string
    amount: number
    isBillable: boolean
    description: string
  }) {
    const count = await ProjectExpense.query().count('* as total').first()
    const seq = Number(count?.$extras?.total || 0) + 1
    const code = `EXP-${DateTime.now().year}-${String(seq).padStart(4, '0')}`

    return ProjectExpense.create({
      code,
      projectId: payload.projectId,
      employeeId: payload.employeeId || null,
      category: payload.category || 'travel',
      expenseDate: payload.expenseDate || DateTime.now().toISODate() || '2026-01-01',
      amount: Math.max(0.01, roundMoney(payload.amount)),
      isBillable: payload.isBillable,
      approvalStatus: 'submitted',
      description: payload.description.trim(),
    })
  }

  /**
   * 4. Manager Approval Queue (msdyn_projectapproval)
   * Approving automatically generates Cost & Unbilled Sales Actuals (msdyn_actual)!
   */
  async getApprovalsWorkspace() {
    const [pendingTime, pendingExpenses] = await Promise.all([
      ProjectTimesheet.query()
        .where('approval_status', 'submitted')
        .preload('project')
        .preload('task')
        .preload('employee')
        .orderBy('date', 'asc'),
      ProjectExpense.query()
        .where('approval_status', 'submitted')
        .preload('project')
        .preload('employee')
        .orderBy('expense_date', 'asc'),
    ])

    const pendingTimeHours = roundMoney(pendingTime.reduce((s, t) => s + Number(t.hours || 0), 0))
    const pendingExpenseTotal = roundMoney(
      pendingExpenses.reduce((s, e) => s + Number(e.amount || 0), 0)
    )

    return { pendingTime, pendingExpenses, pendingTimeHours, pendingExpenseTotal }
  }

  async processApproval(
    entryKind: 'time' | 'expense',
    entryId: number,
    decision: 'approve' | 'reject',
    approverName: string
  ) {
    return db.transaction(async (trx) => {
      const year = DateTime.now().year
      const actualCount = await ProjectActual.query({ client: trx }).count('* as total').first()
      let seq = Number(actualCount?.$extras?.total || 0)

      const nextActualCode = () => {
        seq++
        return `ACT-${year}-${String(seq).padStart(4, '0')}`
      }

      if (entryKind === 'time') {
        const ts = await ProjectTimesheet.query({ client: trx }).where('id', entryId).firstOrFail()

        ts.approvalStatus = decision === 'approve' ? 'approved' : 'rejected'
        ts.approvedBy = approverName
        ts.approvedAt = DateTime.now()
        await ts.useTransaction(trx).save()

        if (decision === 'approve') {
          const contract = await ProjectContract.query({ client: trx })
            .where('project_id', ts.projectId)
            .where('status', 'active')
            .first()

          const qty = Number(ts.hours || 0)
          const costRate = Number(ts.costRate || 650)
          const billRate = Number(ts.billRate || 1250)

          // 1. Cost Actual
          await ProjectActual.create(
            {
              code: nextActualCode(),
              projectId: ts.projectId,
              contractId: contract?.id || null,
              employeeId: ts.employeeId,
              transactionType: 'cost',
              transactionClass: 'time',
              transactionDate: ts.date,
              quantity: qty,
              unitPrice: costRate,
              amount: roundMoney(qty * costRate),
              billingStatus: 'not_chargeable',
              description: ts.description || `Onaylı Zaman Girişi (${qty} sa)`,
            },
            { client: trx }
          )

          // 2. Unbilled Sales Actual (if chargeable)
          if ((ts.billingType || 'chargeable') === 'chargeable') {
            await ProjectActual.create(
              {
                code: nextActualCode(),
                projectId: ts.projectId,
                contractId: contract?.id || null,
                employeeId: ts.employeeId,
                transactionType: 'unbilled_sales',
                transactionClass: 'time',
                transactionDate: ts.date,
                quantity: qty,
                unitPrice: billRate,
                amount: roundMoney(qty * billRate),
                billingStatus: 'ready_to_invoice',
                description: ts.description || `Faturalanabilir Efor (${qty} sa)`,
              },
              { client: trx }
            )
          }
        }
        return { label: `${ts.hours} saatlik zaman girişi` }
      }

      // Expense approval
      const exp = await ProjectExpense.query({ client: trx }).where('id', entryId).firstOrFail()
      exp.approvalStatus = decision === 'approve' ? 'approved' : 'rejected'
      exp.approvedBy = approverName
      await exp.useTransaction(trx).save()

      if (decision === 'approve') {
        const contract = await ProjectContract.query({ client: trx })
          .where('project_id', exp.projectId)
          .where('status', 'active')
          .first()

        const amt = roundMoney(Number(exp.amount || 0))
        await ProjectActual.create(
          {
            code: nextActualCode(),
            projectId: exp.projectId,
            contractId: contract?.id || null,
            employeeId: exp.employeeId,
            transactionType: 'cost',
            transactionClass: 'expense',
            transactionDate: exp.expenseDate,
            quantity: 1,
            unitPrice: amt,
            amount: amt,
            billingStatus: 'not_chargeable',
            description: `${exp.code} — ${exp.description}`,
          },
          { client: trx }
        )

        if (exp.isBillable) {
          await ProjectActual.create(
            {
              code: nextActualCode(),
              projectId: exp.projectId,
              contractId: contract?.id || null,
              employeeId: exp.employeeId,
              transactionType: 'unbilled_sales',
              transactionClass: 'expense',
              transactionDate: exp.expenseDate,
              quantity: 1,
              unitPrice: amt,
              amount: amt,
              billingStatus: 'ready_to_invoice',
              description: `${exp.code} — ${exp.description}`,
            },
            { client: trx }
          )
        }
      }

      return { label: `${exp.code} masraf kaydı` }
    })
  }

  /**
   * 5. Universal Resource Scheduling (msdyn_bookableresourcebooking)
   */
  async getResourcesWorkspace(companyId: number) {
    const [bookings, analytics, projects, employees] = await Promise.all([
      ProjectResourceBooking.query()
        .preload('project')
        .preload('employee', (eq) => eq.preload('department'))
        .orderBy('start_date', 'asc'),
      projectEnterpriseService.getAnalyticsWorkspace(companyId),
      Project.query().orderBy('name', 'asc'),
      HrEmployee.query().where('status', '!=', 'inactive').orderBy('name', 'asc'),
    ])

    const hardHours = roundMoney(
      bookings
        .filter((b) => b.bookingType === 'hard' && b.status !== 'cancelled')
        .reduce((s, b) => s + Number(b.allocatedHours || 0), 0)
    )
    const softHours = roundMoney(
      bookings
        .filter((b) => b.bookingType === 'soft' && b.status !== 'cancelled')
        .reduce((s, b) => s + Number(b.allocatedHours || 0), 0)
    )

    return {
      bookings,
      utilization: analytics.utilization,
      settings: analytics.settings,
      projects,
      employees,
      hardHours,
      softHours,
    }
  }

  async createResourceBooking(payload: {
    projectId: number
    employeeId: number
    roleName: string
    bookingType: ResourceBookingType
    startDate: string
    endDate: string
    allocatedHours: number
  }) {
    return ProjectResourceBooking.create({
      projectId: payload.projectId,
      employeeId: payload.employeeId,
      roleName: payload.roleName.trim() || 'Danışman',
      bookingType: payload.bookingType === 'soft' ? 'soft' : 'hard',
      startDate: payload.startDate || DateTime.now().toISODate() || '2026-01-01',
      endDate: payload.endDate || DateTime.now().plus({ days: 30 }).toISODate() || '2026-02-01',
      allocatedHours: Math.max(1, roundMoney(payload.allocatedHours)),
      status: payload.bookingType === 'soft' ? 'proposed' : 'committed',
    })
  }

  /**
   * 6. Project Contracts & Milestones (msdyn_projectcontract)
   */
  async getContractsWorkspace() {
    const [contracts, milestones, projects, contacts] = await Promise.all([
      ProjectContract.query().preload('project').preload('customer').orderBy('id', 'desc'),
      ProjectMilestone.query().preload('project').orderBy('due_date', 'asc'),
      Project.query().orderBy('name', 'asc'),
      Contact.query().where('is_customer', true).orderBy('name', 'asc'),
    ])

    const totalContractValue = roundMoney(
      contracts.reduce((s, c) => s + Number(c.contractValue || 0), 0)
    )
    const totalBilled = roundMoney(contracts.reduce((s, c) => s + Number(c.billedAmount || 0), 0))
    const readyMilestonesTotal = roundMoney(
      milestones
        .filter((m) => m.status === 'ready_to_bill')
        .reduce((s, m) => s + Number(m.billingAmount || 0), 0)
    )

    return {
      contracts,
      milestones,
      projects,
      contacts,
      totalContractValue,
      totalBilled,
      readyMilestonesTotal,
    }
  }

  async createContract(payload: {
    title: string
    projectId: number
    contactId?: number | null
    billingMethod: ContractBillingMethod
    contractValue: number
    startDate?: string | null
    endDate?: string | null
    notes?: string | null
  }) {
    const count = await ProjectContract.query().count('* as total').first()
    const seq = Number(count?.$extras?.total || 0) + 1
    const code = `CTR-${DateTime.now().year}-${String(seq).padStart(4, '0')}`

    return ProjectContract.create({
      code,
      title: payload.title.trim(),
      projectId: payload.projectId,
      contactId: payload.contactId || null,
      billingMethod: payload.billingMethod === 'fixed_price' ? 'fixed_price' : 'time_and_material',
      contractValue: Math.max(0, roundMoney(payload.contractValue)),
      billedAmount: 0,
      startDate: payload.startDate || null,
      endDate: payload.endDate || null,
      status: 'active',
      notes: payload.notes || null,
    })
  }

  /**
   * 7. Project Actuals Ledger & Proforma Invoice Generation (msdyn_actual)
   */
  async getActualsWorkspace(typeFilter: string) {
    const all = await ProjectActual.query()
      .preload('project')
      .preload('contract')
      .preload('employee')
      .orderBy('transaction_date', 'desc')
      .orderBy('id', 'desc')

    const projects = await Project.query().orderBy('name', 'asc')

    const totalCost = roundMoney(
      all.filter((a) => a.transactionType === 'cost').reduce((s, a) => s + Number(a.amount || 0), 0)
    )
    const totalUnbilled = roundMoney(
      all
        .filter(
          (a) => a.transactionType === 'unbilled_sales' && a.billingStatus === 'ready_to_invoice'
        )
        .reduce((s, a) => s + Number(a.amount || 0), 0)
    )
    const totalBilled = roundMoney(
      all
        .filter((a) => a.transactionType === 'billed_sales')
        .reduce((s, a) => s + Number(a.amount || 0), 0)
    )

    const counts = {
      all: all.length,
      cost: all.filter((a) => a.transactionType === 'cost').length,
      unbilled_sales: all.filter((a) => a.transactionType === 'unbilled_sales').length,
      billed_sales: all.filter((a) => a.transactionType === 'billed_sales').length,
    }

    const activeType = typeFilter && typeFilter !== 'all' ? typeFilter : 'all'
    const actuals = activeType === 'all' ? all : all.filter((a) => a.transactionType === activeType)

    return { actuals, projects, counts, totalCost, totalUnbilled, totalBilled, activeType }
  }

  async generateProformaInvoice(projectId: number) {
    const project = await Project.findOrFail(projectId)
    if (!project.contactId) {
      throw new Error('Bu projeye bağlı müşteri (Cari) tanımlı değil.')
    }

    const unbilledActuals = await ProjectActual.query()
      .where('project_id', projectId)
      .where('transaction_type', 'unbilled_sales')
      .where('billing_status', 'ready_to_invoice')

    if (unbilledActuals.length === 0) {
      throw new Error(
        'Bu proje için faturalanmayı bekleyen onaylı gerçekleşen (Unbilled Sales) bulunamadı.'
      )
    }

    const untaxedAmount = roundMoney(unbilledActuals.reduce((s, a) => s + Number(a.amount || 0), 0))
    const vatRate = SYSTEM_DEFAULTS.defaultVatRate
    const taxAmount = roundMoney(untaxedAmount * vatRate)
    const totalAmount = roundMoney(untaxedAmount + taxAmount)
    const today = DateTime.now().toISODate() || '2026-01-01'

    return db.transaction(async (trx) => {
      const ref = await generateSequence(Invoice, {
        prefix: 'INV',
        year: DateTime.now().year,
        padding: 4,
        column: 'ref',
        client: trx,
      })

      const invoice = await Invoice.create(
        {
          ref,
          type: 'out_invoice',
          contactId: project.contactId!,
          invoiceDate: today,
          dueDate: today,
          status: 'draft',
          paymentState: 'not_paid',
          sourceDocument: project.code,
          untaxedAmount,
          taxAmount,
          totalAmount,
          amountPaid: 0,
          amountResidual: totalAmount,
          notes: `[${project.code}] ${project.name} — Dynamics 365 Proje Faturalaması (${unbilledActuals.length} kalem).`,
        },
        { client: trx }
      )

      const defaultProduct =
        (await ProductTemplate.query({ client: trx }).where('type', 'service').first()) ||
        (await ProductTemplate.query({ client: trx }).first())

      await InvoiceLine.create(
        {
          invoiceId: invoice.id,
          productId: defaultProduct ? defaultProduct.id : 1,
          productName: `${project.name} — Proje Hizmet & Masraf Hak Edişi`,
          qty: 1,
          unitPrice: untaxedAmount,
          taxRate: vatRate * 100,
          taxAmount,
          subtotal: totalAmount,
        },
        { client: trx }
      )

      for (const act of unbilledActuals) {
        act.transactionType = 'billed_sales'
        act.billingStatus = 'invoiced'
        act.invoiceId = invoice.id
        await act.useTransaction(trx).save()
      }

      const activeContract = await ProjectContract.query({ client: trx })
        .where('project_id', projectId)
        .where('status', 'active')
        .first()
      if (activeContract) {
        activeContract.billedAmount = roundMoney(
          Number(activeContract.billedAmount || 0) + untaxedAmount
        )
        await activeContract.useTransaction(trx).save()
      }

      return invoice
    })
  }

  /**
   * 8. WBS Task Operations inside 360° Project Hub
   */
  async createWbsTask(payload: {
    projectId: number
    title: string
    wbsCode?: string | null
    roleName?: string | null
    assignedTo?: number | null
    stage?: string
    priority?: number
    estimatedHours?: number
    deadline?: string | null
    billingType?: 'chargeable' | 'non_chargeable' | 'complimentary'
  }) {
    const stage: TaskStage = isTaskStage(payload.stage) ? payload.stage : 'todo'
    return ProjectTask.create({
      projectId: payload.projectId,
      title: payload.title.trim(),
      wbsCode: payload.wbsCode?.trim() || null,
      roleName: payload.roleName?.trim() || 'Danışman',
      assignedTo: payload.assignedTo || null,
      stage,
      priority: Number(payload.priority || 2),
      estimatedHours: Math.max(0, Number(payload.estimatedHours || 0)),
      spentHours: 0,
      deadline: payload.deadline || null,
      billingType: payload.billingType || 'chargeable',
      isCompleted: stage === 'done',
    })
  }

  async updateWbsTaskStage(taskId: number, stage: string) {
    const task = await ProjectTask.findOrFail(taskId)
    if (isTaskStage(stage)) {
      task.stage = stage
      task.isCompleted = stage === 'done'
      task.progress = stage === 'done' ? 100 : stage === 'in_progress' ? 50 : task.progress
      await task.save()
    }
    return task
  }

  async deleteWbsTask(taskId: number) {
    const task = await ProjectTask.findOrFail(taskId)
    const projectId = task.projectId
    await task.delete()
    return projectId
  }

  async deleteTimeEntry(id: number) {
    const ts = await ProjectTimesheet.findOrFail(id)
    const projectId = ts.projectId
    await ts.delete()
    return projectId
  }
}

export const projectOperationsService = new ProjectOperationsService()
export default projectOperationsService
