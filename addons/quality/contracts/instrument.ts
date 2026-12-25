/** Ölçüm aletleri sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface InstrumentDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly serialNo: string
  readonly location: string
  readonly intervalDays: number
  readonly calibratedOn: string | null
  readonly certificateNo: string
  readonly nextDueOn: string | null
  readonly responsibleId: string | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface InstrumentInput {
  readonly code: string
  readonly name: string
  readonly serialNo?: string
  readonly location?: string
  readonly intervalDays: number
  readonly calibratedOn?: string
  readonly certificateNo?: string
  readonly responsibleId?: string
  readonly active?: boolean
}

/** İzin: quality.instrument.read */
export const ListInstruments = defineQuery<Record<string, never>, InstrumentDto[]>('quality.list-instruments.v1')
/** İzin: quality.instrument.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageInstruments = defineQuery<{ readonly grid: PageRequest }, PageResult<InstrumentDto>>('quality.page-instruments.v1')
/** İzin: quality.instrument.read */
export const GetInstrument = defineQuery<{ readonly id: string }, InstrumentDto>('quality.get-instrument.v1')
/** İzin: quality.instrument.create */
export const CreateInstrument = defineCommand<InstrumentInput, InstrumentDto>('quality.create-instrument.v1')
/** İzin: quality.instrument.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateInstrument = defineCommand<
  InstrumentInput & { readonly id: string; readonly version: number },
  InstrumentDto
>('quality.update-instrument.v1')
/** İzin: quality.instrument.delete */
export const DeleteInstrument = defineCommand<{ readonly id: string }, void>('quality.delete-instrument.v1')
/** İzin: quality.instrument.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListInstrumentLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('quality.list-instrument-link-choices.v1')
export interface InstrumentTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: quality.instrument.read. Kaydın geçmişi, en yeni önce. */
export const GetInstrumentTimeline = defineQuery<{ readonly id: string }, InstrumentTimelineItem[]>('quality.get-instrument-timeline.v1')
