/** DÖF kayıtları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, definePanelSlot, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Tür seçenekleri */
export const CapaTypeOptions = translated([
  { value: 'corrective', label: 'Düzeltici' },
  { value: 'preventive', label: 'Önleyici' },
] as const)
export type CapaType = (typeof CapaTypeOptions)[number]['value']

/** Analiz yöntemi seçenekleri */
export const CapaAnalysisMethodOptions = translated([
  { value: 'five_why', label: '5 Neden' },
  { value: 'fishbone', label: 'Balık kılçığı' },
  { value: 'other', label: 'Diğer' },
] as const)
export type CapaAnalysisMethod = (typeof CapaAnalysisMethodOptions)[number]['value']

/** Etkinlik seçenekleri */
export const CapaEffectiveOptions = translated([
  { value: 'yes', label: 'Etkili' },
  { value: 'no', label: 'Etkisiz' },
] as const)
export type CapaEffective = (typeof CapaEffectiveOptions)[number]['value']

export interface CapaDto {
  readonly id: string
  readonly number: string
  readonly subject: string
  readonly type: CapaType
  readonly ownerId: string
  readonly dueOn: string | null
  readonly problem: string
  readonly analysisMethod: CapaAnalysisMethod
  readonly why1: string
  readonly why2: string
  readonly why3: string
  readonly why4: string
  readonly why5: string
  readonly causePeople: string
  readonly causeMethod: string
  readonly causeMachine: string
  readonly causeMaterial: string
  readonly causeMeasurement: string
  readonly causeEnvironment: string
  readonly rootCause: string
  readonly checkOn: string | null
  readonly effective: CapaEffective | null
  readonly checkNote: string
  readonly closedOn: string | null
  readonly status: CapaStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface CapaInput {
  readonly subject: string
  readonly type: CapaType
  readonly ownerId: string
  readonly dueOn?: string
  readonly problem: string
  readonly analysisMethod: CapaAnalysisMethod
  readonly why1?: string
  readonly why2?: string
  readonly why3?: string
  readonly why4?: string
  readonly why5?: string
  readonly causePeople?: string
  readonly causeMethod?: string
  readonly causeMachine?: string
  readonly causeMaterial?: string
  readonly causeMeasurement?: string
  readonly causeEnvironment?: string
  readonly rootCause?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: quality.capa.read */
export const ListCapas = defineQuery<Record<string, never>, CapaDto[]>('quality.list-capas.v1')
/** İzin: quality.capa.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageCapas = defineQuery<{ readonly grid: PageRequest }, PageResult<CapaDto>>('quality.page-capas.v1')
/** İzin: quality.capa.read */
export const GetCapa = defineQuery<{ readonly id: string }, CapaDto>('quality.get-capa.v1')
/** İzin: quality.capa.create */
export const CreateCapa = defineCommand<CapaInput, CapaDto>('quality.create-capa.v1')
/** İzin: quality.capa.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateCapa = defineCommand<
  CapaInput & { readonly id: string; readonly version: number },
  CapaDto
>('quality.update-capa.v1')
/** İzin: quality.capa.delete */
export const DeleteCapa = defineCommand<{ readonly id: string }, void>('quality.delete-capa.v1')

export type CapaStatus = 'open' | 'analysis' | 'action' | 'verification' | 'closed'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const CapaMachine = translated({
  initial: 'open',
  /** Bu durumlarda da düzenlenir; silme yalnızca ilk durumda. */
  editable: ['open', 'analysis', 'action'],
  states: [
    { id: 'open', label: 'Açık', tone: 'warning' },
    { id: 'analysis', label: 'Analiz', tone: 'info' },
    { id: 'action', label: 'Aksiyon', tone: 'info' },
    { id: 'verification', label: 'Doğrulama', tone: 'warning' },
    { id: 'closed', label: 'Kapandı', tone: 'success' },
  ],
  transitions: [
    { id: 'analyze', label: 'Analize başla', from: ['open'], to: 'analysis', group: 'Süreç' },
    { id: 'act', label: 'Aksiyona geç', from: ['analysis'], to: 'action', group: 'Süreç' },
    { id: 'verify', label: 'Doğrulamaya gönder', from: ['action'], to: 'verification', group: 'Süreç' },
    { id: 'close', label: 'Etkili, kapat', from: ['verification'], to: 'closed', group: 'Süreç' },
    { id: 'reopen', label: 'Etkisiz, aksiyona dön', from: ['verification'], to: 'action', group: 'Süreç' },
  ],
} as const satisfies {
  initial: CapaStatus
  editable: readonly CapaStatus[]
  states: ReadonlyArray<{ id: CapaStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly CapaStatus[]; to: CapaStatus; group: string }>
})

/** İzin: quality.capa.analyze. Analize başla: open → analysis */
export const AnalyzeCapa = defineCommand<{ readonly id: string; readonly version: number }, CapaDto>(
  'quality.analyze-capa.v1'
)

/** İzin: quality.capa.act. Aksiyona geç: analysis → action */
export const ActCapa = defineCommand<{ readonly id: string; readonly version: number }, CapaDto>(
  'quality.act-capa.v1'
)

/** İzin: quality.capa.verify. Doğrulamaya gönder: action → verification */
export const VerifyCapa = defineCommand<{ readonly id: string; readonly version: number; readonly checkOn?: string }, CapaDto>(
  'quality.verify-capa.v1'
)

/** İzin: quality.capa.close. Etkili, kapat: verification → closed */
export const CloseCapa = defineCommand<{ readonly id: string; readonly version: number; readonly checkNote?: string }, CapaDto>(
  'quality.close-capa.v1'
)

/** İzin: quality.capa.reopen. Etkisiz, aksiyona dön: verification → action */
export const ReopenCapa = defineCommand<{ readonly id: string; readonly version: number; readonly checkNote: string }, CapaDto>(
  'quality.reopen-capa.v1'
)
/** İzin: quality.capa.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListCapaLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('quality.list-capa-link-choices.v1')
/** DÖF ekranında başka modüllerin paneli. */
export const CapaPanel = definePanelSlot<{ readonly capaId: string; readonly status: string }>(
  'quality.capa-panel'
)
export interface CapaTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: quality.capa.read. Kaydın geçmişi, en yeni önce. */
export const GetCapaTimeline = defineQuery<{ readonly id: string }, CapaTimelineItem[]>('quality.get-capa-timeline.v1')
/** İzin: quality.capa.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetCapaCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'quality.get-capa-custom-fields.v1'
)
