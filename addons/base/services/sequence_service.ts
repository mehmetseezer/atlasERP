import db from '@adonisjs/lucid/services/db'
import Sequence from '../models/sequence.ts'
import { DateTime } from 'luxon'

export interface SequenceOptions {
  name?: string
  prefix?: string
  suffix?: string
  padding?: number
  numberNext?: number
  numberIncrement?: number
}

export class SequenceService {
  /**
   * Format dynamic date tokens in prefix or suffix.
   * Supports %(year)s, %(y)s, %(month)s, %(day)s
   */
  private formatPattern(pattern: string, date: DateTime = DateTime.now()): string {
    return pattern
      .replace(/%\(year\)s/g, date.toFormat('yyyy'))
      .replace(/%\(y\)s/g, date.toFormat('yy'))
      .replace(/%\(month\)s/g, date.toFormat('MM'))
      .replace(/%\(day\)s/g, date.toFormat('dd'))
  }

  /**
   * Get or create a default sequence definition
   */
  async ensureSequence(
    code: string,
    companyId?: number | null,
    defaults?: SequenceOptions
  ): Promise<Sequence> {
    const existing = await Sequence.query()
      .where('code', code)
      .where((q) => {
        if (companyId) {
          q.where('company_id', companyId).orWhereNull('company_id')
        } else {
          q.whereNull('company_id')
        }
      })
      .orderBy('company_id', 'desc')
      .first()

    if (existing) {
      return existing
    }

    const defaultPrefix = code.includes('.')
      ? `${code.split('.')[0].toUpperCase().slice(0, 3)}-%(year)s-`
      : 'DOC-%(year)s-'

    return Sequence.create({
      code,
      name: defaults?.name || `${code.toUpperCase()} Sequence`,
      prefix: defaults?.prefix ?? defaultPrefix,
      suffix: defaults?.suffix ?? null,
      padding: defaults?.padding ?? 6,
      numberNext: defaults?.numberNext ?? 1,
      numberIncrement: defaults?.numberIncrement ?? 1,
      companyId: companyId ?? null,
    })
  }

  /**
   * Concurrency-safe atomic sequence number generator.
   * Increments monotonically inside a transaction.
   */
  async next(code: string, companyId?: number | null, externalTrx?: any): Promise<string> {
    const handler = async (trx: any) => {
      // Find matching sequence for specific company first, then fallback to global (null)
      let sequence = await Sequence.query({ client: trx })
        .where('code', code)
        .where((q) => {
          if (companyId) {
            q.where('company_id', companyId)
          } else {
            q.whereNull('company_id')
          }
        })
        .forUpdate()
        .first()

      if (!sequence && companyId) {
        // Fallback to global sequence if company-specific does not exist
        sequence = await Sequence.query({ client: trx })
          .where('code', code)
          .whereNull('company_id')
          .forUpdate()
          .first()
      }

      if (!sequence) {
        // Create initial default sequence
        let defaultPrefix = 'DOC-%(year)s-'
        if (code === 'sales.order') {
          defaultPrefix = 'SO-%(year)s-'
        } else if (code === 'sales.quotation') {
          defaultPrefix = 'QTN-%(year)s-'
        } else if (code.includes('.')) {
          defaultPrefix = `${code.split('.')[0].toUpperCase().slice(0, 3)}-%(year)s-`
        }

        sequence = await Sequence.create(
          {
            code,
            name: `${code.toUpperCase()} Sequence`,
            prefix: defaultPrefix,
            suffix: null,
            padding: 6,
            numberNext: 1,
            numberIncrement: 1,
            companyId: companyId ?? null,
          },
          { client: trx }
        )
      }

      const currentNumber = sequence.numberNext
      const increment = sequence.numberIncrement || 1

      // Increment atomically in DB
      sequence.numberNext = currentNumber + increment
      sequence.useTransaction(trx)
      await sequence.save()

      // Format sequence output
      const now = DateTime.now()
      const prefix = this.formatPattern(sequence.prefix || '', now)
      const suffix = sequence.suffix ? this.formatPattern(sequence.suffix, now) : ''
      const numStr = String(currentNumber).padStart(sequence.padding, '0')

      return `${prefix}${numStr}${suffix}`
    }

    if (externalTrx) {
      return handler(externalTrx)
    }
    return db.transaction(handler)
  }
}

export const sequenceService = new SequenceService()
