/** Tehlikeli madde seferinin U-ETDS bildirimi (ADR-0079): numara elle yazılır, servise bağlanılmaz. */
import { ConflictError, NotFoundError, __ } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type QueryBus } from '@atlas/sdk'
import { GetTrip, RecordTripUetds, type TripDetailDto } from '../contracts/index.ts'
import type { LogisticsDeps } from './deps.ts'

export function hazardCommandHandlers({ t }: LogisticsDeps, queries: () => QueryBus) {
  const record: CommandHandlerRegistration<{ id: string; version: number; number: string }, TripDetailDto> = {
    command: RecordTripUetds,
    access: { permission: 'logistics.trip.update' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const number = r.text('number', { max: 60 }) ?? ''
      r.done()
      return { id, version, number }
    },
    async handle({ id, version, number }, ctx) {
      const trip = await t.trips.lockForUpdate({ id })
      if (!trip) throw new NotFoundError(__('Sefer bulunamadı.'))
      if (number && !(await t.orders.find({ trip_id: id })).some((o) => o.un_no)) throw new ConflictError(__('Bu seferde tehlikeli madde yok.'))
      await t.trips.updateVersioned({ id }, version, { uetds_no: number, updated_at: ctx.now().toISOString() })
      ctx.audit.resource('logistics.trip', id, { uetdsNo: { before: trip.uetds_no, after: number } })
      return queries().ask(GetTrip, { id })
    },
  }
  return [record]
}
