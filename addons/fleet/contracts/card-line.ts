/** Yakıt kartı ekstresi sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface CardLineDto {
  readonly id: string
  readonly plate: string
  readonly vehicleId: string | null
  readonly fueledOn: string
  readonly liters: string
  readonly amount: string
  readonly odometer: number | null
  readonly station: string
  readonly cardNo: string
  readonly receiptNo: string
  readonly problem: string
  readonly statement: string
  readonly fuelLogId: string | null
  readonly status: CardLineStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CardLineInput {
  readonly plate: string
  readonly vehicleId?: string
  readonly fueledOn: string
  readonly liters: string
  readonly amount: string
  readonly odometer?: number
  readonly station?: string
  readonly cardNo?: string
  readonly receiptNo?: string
}

/** İzin: fleet.card-line.read */
export const ListCardLines = defineQuery<Record<string, never>, CardLineDto[]>('fleet.list-card-lines.v1')
/** İzin: fleet.card-line.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCardLines = defineQuery<{ readonly grid: PageRequest }, PageResult<CardLineDto>>('fleet.page-card-lines.v1')
/** İzin: fleet.card-line.read */
export const GetCardLine = defineQuery<{ readonly id: string }, CardLineDto>('fleet.get-card-line.v1')
/** İzin: fleet.card-line.create */
export const CreateCardLine = defineCommand<CardLineInput, CardLineDto>('fleet.create-card-line.v1')
/** İzin: fleet.card-line.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCardLine = defineCommand<
  CardLineInput & { readonly id: string; readonly version: number },
  CardLineDto
>('fleet.update-card-line.v1')
/** İzin: fleet.card-line.delete */
export const DeleteCardLine = defineCommand<{ readonly id: string }, void>('fleet.delete-card-line.v1')

export type CardLineStatus = 'pending' | 'posted' | 'ignored'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const CardLineMachine = translated({
  initial: 'pending',
  states: [
    { id: 'pending', label: 'Bekliyor', tone: 'warning' },
    { id: 'posted', label: 'Aktarıldı', tone: 'success' },
    { id: 'ignored', label: 'Yok sayıldı', aside: true },
  ],
  transitions: [
    { id: 'post', label: 'Yakıt kaydına aktar', from: ['pending'], to: 'posted', group: 'Süreç' },
    { id: 'ignore', label: 'Yok say', from: ['pending'], to: 'ignored', group: 'Süreç' },
    { id: 'reopen', label: 'Yeniden beklet', from: ['ignored'], to: 'pending', group: 'Süreç' },
  ],
} as const satisfies {
  initial: CardLineStatus
  states: ReadonlyArray<{ id: CardLineStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly CardLineStatus[]; to: CardLineStatus; group: string }>
})

/** İzin: fleet.card-line.post. Yakıt kaydına aktar: pending → posted */
export const PostCardLine = defineCommand<{ readonly id: string; readonly version: number; readonly vehicleId: string }, CardLineDto>(
  'fleet.post-card-line.v1'
)

/** İzin: fleet.card-line.ignore. Yok say: pending → ignored */
export const IgnoreCardLine = defineCommand<{ readonly id: string; readonly version: number }, CardLineDto>(
  'fleet.ignore-card-line.v1'
)

/** İzin: fleet.card-line.reopen. Yeniden beklet: ignored → pending */
export const ReopenCardLine = defineCommand<{ readonly id: string; readonly version: number }, CardLineDto>(
  'fleet.reopen-card-line.v1'
)
