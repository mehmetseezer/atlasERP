import type { Demo } from '../demo.ts'
import { accountingSetup, monthClose, officialPayments } from './accounting.ts'
import { assetLife, depreciation } from './assets.ts'
import { crmSetup, importedLeads, leads, opportunities } from './crm.ts'
import { edocuments } from './edocument.ts'
import { fleetLife, fleetSetup } from './fleet.ts'
import { balanceLetters, bankStatement, closings, collections, heldBill, instruments, monthlyExpenses, paymentRuns, plannedPayments } from './finance.ts'
import { helpdeskSetup, tickets } from './helpdesk.ts'
import { hrRequests, hrSetup, staffRecords } from './hr.ts'
import { logisticsJobs, logisticsSetup } from './logistics.ts'
import { breakdown, maintenanceSetup, preventiveMaintenance } from './maintenance.ts'
import { manufacturingSetup, produceDesks, producePedestals, produceSubcontract, productionToday } from './manufacturing.ts'
import { opening } from './opening.ts'
import { payrollMonths, payrollSetup, payrollYearEnd } from './payroll.ts'
import { posDays, posSetup } from './pos.ts'
import { hourlyProject, officeProject, otherProjects, progressProject, projectSetup } from './project.ts'
import { purchaseAgreement, purchaseImport, purchaseRegular, purchaseRequests, purchaseRfq, purchaseSetup, supplierQuality } from './purchase.ts'
import { customerComplaint, qualitySetup } from './quality.ts'
import { quotations, saleComplete, saleDealer, saleExport, saleInProgress, saleOverdue, salePartial, saleReturned, salesSetup } from './sales.ts'
import { replenishment, stockAdjustments, stockCounts, storeSupply } from './stock.ts'
import { STEADY_TRADE } from './trading.ts'

export interface Scenario {
  readonly name: string
  readonly play: (demo: Demo) => Promise<void>
}

const all = {
  hrSetup, staffRecords, hrRequests, payrollSetup, payrollMonths, payrollYearEnd, assetLife, depreciation, fleetSetup, fleetLife, logisticsSetup, logisticsJobs,
  crmSetup, leads, opportunities, importedLeads, projectSetup, officeProject, progressProject, hourlyProject, otherProjects, helpdeskSetup, tickets,
  accountingSetup, monthClose, officialPayments, monthlyExpenses, instruments, paymentRuns, bankStatement, balanceLetters, closings, collections, heldBill, plannedPayments,
  storeSupply, stockAdjustments, stockCounts, replenishment, posSetup, posDays,
  edocuments, opening, salesSetup, saleComplete, salePartial, saleReturned, saleOverdue, saleDealer, quotations, saleInProgress, saleExport,
  qualitySetup, customerComplaint, maintenanceSetup, preventiveMaintenance, breakdown,
  manufacturingSetup, produceDesks, producePedestals, produceSubcontract, productionToday,
  purchaseSetup, purchaseRfq, purchaseRegular, purchaseAgreement, purchaseRequests, purchaseImport, supplierQuality,
}

export const SCENARIOS: readonly Scenario[] = [...Object.entries(all).map(([name, play]) => ({ name, play })), ...STEADY_TRADE]
