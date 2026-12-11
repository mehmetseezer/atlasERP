import { BaseModel, column, belongsTo, hasMany } from '@adonisjs/lucid/orm'
import type { BelongsTo, HasMany } from '@adonisjs/lucid/types/relations'
import { DateTime } from 'luxon'
import { safeDateTime } from '../../../app/core/utils/date_helper.ts'
import type {
  ContactType,
  PartnerCategory,
  PartnerLifecycleStatus,
  RiskLevel,
} from '../constants.ts'
import ContactSegment from './contact_segment.ts'
import ContactPaymentTerm from './contact_payment_term.ts'
import ContactRole from './contact_role.ts'
import ContactAddress from './contact_address.ts'
import ContactBankAccount from './contact_bank_account.ts'
import ContactRelationship from './contact_relationship.ts'
import ContactCompanyView from './contact_company_view.ts'
import ContactDocument from './contact_document.ts'
import ContactActivity from './contact_activity.ts'

export default class Contact extends BaseModel {
  static table = 'contacts'

  @column({ isPrimary: true })
  declare id: number

  // ── Core Identity (100% Backward-Compatible Contract) ──────────────────────
  @column({ columnName: 'bp_code' })
  declare bpCode: string | null

  @column()
  declare name: string

  @column({ columnName: 'legal_name' })
  declare legalName: string | null

  @column({ columnName: 'trade_name' })
  declare tradeName: string | null

  @column()
  declare company: string | null

  @column()
  declare type: ContactType

  @column({ columnName: 'partner_category' })
  declare partnerCategory: PartnerCategory

  @column({ columnName: 'parent_id' })
  declare parentId: number | null

  @column({ columnName: 'job_title' })
  declare jobTitle: string | null

  @column()
  declare department: string | null

  @column()
  declare email: string | null

  @column()
  declare phone: string | null

  @column()
  declare mobile: string | null

  @column()
  declare city: string | null

  @column()
  declare address: string | null

  @column()
  declare website: string | null

  // ── Tax & E-Transformation (TR + Global) ───────────────────────────────────
  @column({ columnName: 'tax_office' })
  declare taxOffice: string | null

  @column({ columnName: 'tax_id' })
  declare taxId: string | null

  @column({ columnName: 'mersis_no' })
  declare mersisNo: string | null

  @column({ columnName: 'trade_registry_no' })
  declare tradeRegistryNo: string | null

  @column({ columnName: 'kep_address' })
  declare kepAddress: string | null

  @column({ columnName: 'e_invoice_registered', consume: (v) => Boolean(v) })
  declare eInvoiceRegistered: boolean

  @column({ columnName: 'e_invoice_alias' })
  declare eInvoiceAlias: string | null

  @column({ columnName: 'e_dispatch_registered', consume: (v) => Boolean(v) })
  declare eDispatchRegistered: boolean

  // ── Commercial & Classification ────────────────────────────────────────────
  @column()
  declare industry: string | null

  @column({ columnName: 'segment_id' })
  declare segmentId: number | null

  @column({ columnName: 'payment_term_id' })
  declare paymentTermId: number | null

  @column({ columnName: 'currency_code' })
  declare currencyCode: string

  @column()
  declare language: string

  @column({ columnName: 'owner_user_id' })
  declare ownerUserId: number | null

  @column()
  declare tags: string | null

  @column()
  declare notes: string | null

  // ── Credit, Risk, Lifecycle & Data Quality ─────────────────────────────────
  @column({ columnName: 'use_credit_limit', consume: (v) => Boolean(v) })
  declare useCreditLimit: boolean

  @column({ columnName: 'credit_limit' })
  declare creditLimit: number

  @column({ columnName: 'is_customer', consume: (v) => Boolean(v) })
  declare isCustomer: boolean

  @column({ columnName: 'is_supplier', consume: (v) => Boolean(v) })
  declare isSupplier: boolean

  @column({ columnName: 'lifecycle_status' })
  declare lifecycleStatus: PartnerLifecycleStatus

  @column({ columnName: 'hold_reason' })
  declare holdReason: string | null

  @column({ columnName: 'risk_level' })
  declare riskLevel: RiskLevel

  @column({ columnName: 'risk_score' })
  declare riskScore: number

  @column({ columnName: 'data_quality_score' })
  declare dataQualityScore: number

  @column({ columnName: 'data_quality_grade' })
  declare dataQualityGrade: string

  @column({ columnName: 'company_id' })
  declare companyId: number | null

  @column({ columnName: 'created_by' })
  declare createdBy: number | null

  @column({ columnName: 'updated_by' })
  declare updatedBy: number | null

  // ── Relations ──────────────────────────────────────────────────────────────
  @belongsTo(() => Contact, { foreignKey: 'parentId' })
  declare parent: BelongsTo<typeof Contact>

  @hasMany(() => Contact, { foreignKey: 'parentId' })
  declare children: HasMany<typeof Contact>

  @belongsTo(() => ContactSegment, { foreignKey: 'segmentId' })
  declare segment: BelongsTo<typeof ContactSegment>

  @belongsTo(() => ContactPaymentTerm, { foreignKey: 'paymentTermId' })
  declare paymentTerm: BelongsTo<typeof ContactPaymentTerm>

  @hasMany(() => ContactRole, { foreignKey: 'contactId' })
  declare roles: HasMany<typeof ContactRole>

  @hasMany(() => ContactAddress, { foreignKey: 'contactId' })
  declare addresses: HasMany<typeof ContactAddress>

  @hasMany(() => ContactBankAccount, { foreignKey: 'contactId' })
  declare bankAccounts: HasMany<typeof ContactBankAccount>

  @hasMany(() => ContactRelationship, { foreignKey: 'sourceContactId' })
  declare relationships: HasMany<typeof ContactRelationship>

  @hasMany(() => ContactCompanyView, { foreignKey: 'contactId' })
  declare companyViews: HasMany<typeof ContactCompanyView>

  @hasMany(() => ContactDocument, { foreignKey: 'contactId' })
  declare documents: HasMany<typeof ContactDocument>

  @hasMany(() => ContactActivity, { foreignKey: 'contactId' })
  declare activities: HasMany<typeof ContactActivity>

  @column.dateTime({ autoCreate: true, consume: (v) => safeDateTime(v) })
  declare createdAt: DateTime

  @column.dateTime({ autoCreate: true, autoUpdate: true, consume: (v) => safeDateTime(v) })
  declare updatedAt: DateTime | null
}
