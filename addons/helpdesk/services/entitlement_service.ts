import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import CsmEntitlement, {
  type CsmMissingEntitlementPolicy,
  type CsmQuotaType,
  type CsmSupportLevel,
} from '../models/csm_entitlement.ts'
import CsmEntitlementConsumption from '../models/csm_entitlement_consumption.ts'
import HelpdeskTicket from '../models/helpdesk_ticket.ts'
import csmEventService from './csm_event_service.ts'
import audit from '../../../app/core/audit/audit_service.ts'

export interface EntitlementValidationResult {
  valid: boolean
  entitlement: CsmEntitlement | null
  action: 'allow' | 'warn' | 'restrict' | 'require_approval'
  reason: string
}

export interface CreateEntitlementPayload {
  companyId: number
  code: string
  name: string
  customerId: number
  contractNumber?: string | null
  startDate: string
  endDate: string
  supportLevel?: CsmSupportLevel
  includedChannels?: string[]
  priorityEntitlement?: string | null
  quotaType?: CsmQuotaType
  totalQuota?: number
  missingPolicy?: CsmMissingEntitlementPolicy
}

export class EntitlementService {
  async list(companyId: number) {
    return CsmEntitlement.query()
      .where('company_id', companyId)
      .preload('customer')
      .orderBy('id', 'desc')
  }

  async create(payload: CreateEntitlementPayload): Promise<CsmEntitlement> {
    const total = Number(payload.totalQuota || 0)
    return CsmEntitlement.create({
      companyId: payload.companyId,
      code: payload.code.trim().toUpperCase(),
      name: payload.name.trim(),
      customerId: payload.customerId,
      contractNumber: payload.contractNumber?.trim() || null,
      startDate: payload.startDate,
      endDate: payload.endDate,
      status: 'active',
      supportLevel: payload.supportLevel || 'standard',
      coveredProductsJson: '[]',
      coveredAssetsJson: '[]',
      includedChannelsJson: JSON.stringify(
        payload.includedChannels || ['web', 'portal', 'email', 'phone']
      ),
      priorityEntitlement: payload.priorityEntitlement || null,
      quotaType: payload.quotaType || 'cases',
      totalQuota: total,
      remainingQuota: total,
      missingPolicy: payload.missingPolicy || 'warn',
    })
  }

  /**
   * Validates whether a customer has an active, in-date, channel-eligible entitlement with remaining quota.
   * Never silently rejects — returns configurable action (`warn`, `restrict`, `require_approval`).
   */
  async validateForCustomer(
    customerId: number,
    companyId: number,
    options?: {
      channel?: string
      todayIso?: string
      defaultMissingPolicy?: CsmMissingEntitlementPolicy
    }
  ): Promise<EntitlementValidationResult> {
    const today = options?.todayIso || DateTime.now().toISODate() || '2026-01-01'
    const entitlements = await CsmEntitlement.query()
      .where('company_id', companyId)
      .where('customer_id', customerId)
      .orderBy('end_date', 'desc')

    if (!entitlements.length) {
      return {
        valid: false,
        entitlement: null,
        action: options?.defaultMissingPolicy || 'warn',
        reason: 'Müşteri için tanımlı destek hak edişi (Entitlement) bulunamadı.',
      }
    }

    const active = entitlements.find(
      (e) => e.status === 'active' && e.startDate <= today && e.endDate >= today
    )

    if (!active) {
      const latest = entitlements[0]
      return {
        valid: false,
        entitlement: latest,
        action: latest.missingPolicy || 'warn',
        reason: `Müşteri destek sözleşmesinin (${latest.code}) süresi dolmuş veya aktif değil.`,
      }
    }

    if (options?.channel && active.includedChannels.length > 0) {
      if (!active.includedChannels.includes(options.channel)) {
        return {
          valid: false,
          entitlement: active,
          action: active.missingPolicy || 'warn',
          reason: `"${options.channel}" kanalı [${active.code}] sözleşmesine dahil değil.`,
        }
      }
    }

    if (active.quotaType !== 'unlimited' && Number(active.remainingQuota) <= 0) {
      return {
        valid: false,
        entitlement: active,
        action: active.missingPolicy || 'warn',
        reason: `[${active.code}] destek sözleşmesinin kotası tükenmiştir (0/${active.totalQuota}).`,
      }
    }

    return {
      valid: true,
      entitlement: active,
      action: 'allow',
      reason: `[${active.code}] geçerli (${active.supportLevel}, kalan kota: ${active.quotaType === 'unlimited' ? 'Sınırsız' : active.remainingQuota}).`,
    }
  }

  /**
   * Transaction-safe, idempotent quota consumption.
   * Prevents duplicate deduction when a case is reopened, retried, or processed by concurrent workers.
   */
  async consumeQuota(
    entitlementId: number,
    workItemId: number,
    companyId: number,
    units: number,
    idempotencyKey: string,
    reason: string,
    consumedBy: string
  ): Promise<{
    consumption: CsmEntitlementConsumption
    remainingQuota: number
    deduplicated: boolean
  }> {
    if (units <= 0) {
      throw new Error('Tüketilecek kota miktarı sıfırdan büyük olmalıdır.')
    }

    // Fast-path idempotency check
    const existing = await CsmEntitlementConsumption.query()
      .where('company_id', companyId)
      .where('idempotency_key', idempotencyKey)
      .first()

    if (existing) {
      const ent = await CsmEntitlement.findOrFail(entitlementId)
      return {
        consumption: existing,
        remainingQuota: Number(ent.remainingQuota),
        deduplicated: true,
      }
    }

    const result = await db.transaction(async (trx) => {
      // Enforce company isolation on target work item
      await HelpdeskTicket.query({ client: trx })
        .where('id', workItemId)
        .where('company_id', companyId)
        .firstOrFail()

      const ent = await CsmEntitlement.query({ client: trx })
        .where('id', entitlementId)
        .where('company_id', companyId)
        .firstOrFail()

      if (ent.status !== 'active') {
        throw new Error(`Sözleşme [${ent.code}] aktif değil.`)
      }

      // Re-check idempotency inside transaction
      const dup = await CsmEntitlementConsumption.query({ client: trx })
        .where('company_id', companyId)
        .where('idempotency_key', idempotencyKey)
        .first()
      if (dup) {
        return {
          consumption: dup,
          remainingQuota: Number(ent.remainingQuota),
          deduplicated: true,
          exhausted: false,
          code: ent.code,
        }
      }

      let newRemaining = Number(ent.remainingQuota)
      if (ent.quotaType !== 'unlimited') {
        const updated = await db
          .from('csm_entitlements')
          .useTransaction(trx)
          .where('id', ent.id)
          .where('company_id', companyId)
          .where('remaining_quota', '>=', units)
          .update({
            remaining_quota: db.raw('remaining_quota - ?', [units]),
          })

        if (Number(updated || 0) === 0) {
          throw new Error(
            `[${ent.code}] sözleşmesinde yeterli kalan kota yok (gerekli: ${units}, kalan: ${ent.remainingQuota}).`
          )
        }
        newRemaining = Number((Number(ent.remainingQuota) - units).toFixed(2))
      }

      const consumption = await CsmEntitlementConsumption.create(
        {
          companyId,
          entitlementId: ent.id,
          workItemId,
          idempotencyKey,
          unitsConsumed: units,
          reason,
          consumedBy,
          consumedAt: DateTime.now(),
        },
        { client: trx }
      )

      await csmEventService.emit(
        'entitlement.consumed',
        workItemId,
        {
          entitlementId: ent.id,
          code: ent.code,
          workItemId,
          unitsConsumed: units,
          remainingQuota: newRemaining,
        },
        { companyId, trx }
      )

      const exhausted = ent.quotaType !== 'unlimited' && newRemaining <= 0
      if (exhausted) {
        await csmEventService.emit(
          'entitlement.exhausted',
          workItemId,
          {
            entitlementId: ent.id,
            code: ent.code,
            workItemId,
          },
          { companyId, trx }
        )
      }

      return {
        consumption,
        remainingQuota: newRemaining,
        deduplicated: false,
        exhausted,
        code: ent.code,
      }
    })

    if (!result.deduplicated) {
      await audit.log({
        module: 'helpdesk',
        action: 'Entitlement Kota Tüketimi',
        entityType: 'csm_entitlement',
        entityId: entitlementId,
        summary: `[${result.code}] WorkItem #${workItemId} için ${units} birim tüketildi (kalan: ${result.remainingQuota}).`,
      })
    }

    return {
      consumption: result.consumption,
      remainingQuota: result.remainingQuota,
      deduplicated: result.deduplicated,
    }
  }
}

export default new EntitlementService()
