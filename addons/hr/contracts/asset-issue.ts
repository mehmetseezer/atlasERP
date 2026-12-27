/** Zimmetler sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Tür seçenekleri */
export const AssetIssueCategoryOptions = translated([
  { value: 'computer', label: 'Bilgisayar' },
  { value: 'phone', label: 'Telefon ve hat' },
  { value: 'vehicle', label: 'Araç' },
  { value: 'tool', label: 'Alet ve ekipman' },
  { value: 'clothing', label: 'Kıyafet ve koruyucu donanım' },
  { value: 'card', label: 'Kart ve anahtar' },
  { value: 'other', label: 'Diğer' },
] as const)
export type AssetIssueCategory = (typeof AssetIssueCategoryOptions)[number]['value']

export interface AssetIssueDto {
  readonly id: string
  readonly number: string
  readonly employeeId: string
  readonly item: string
  readonly category: AssetIssueCategory
  readonly assetRef: string
  readonly serialNo: string
  readonly issuedOn: string
  readonly dueOn: string | null
  readonly issueCondition: string
  readonly issuedByUserId: string | null
  readonly returnedOn: string | null
  readonly returnCondition: string
  readonly notes: string
  readonly status: AssetIssueStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface AssetIssueInput {
  readonly employeeId: string
  readonly item: string
  readonly category: AssetIssueCategory
  readonly assetRef?: string
  readonly serialNo?: string
  readonly issuedOn: string
  readonly dueOn?: string
  readonly issueCondition?: string
  readonly issuedByUserId?: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: hr.asset-issue.read */
export const ListAssetIssues = defineQuery<Record<string, never>, AssetIssueDto[]>('hr.list-asset-issues.v1')
/** İzin: hr.asset-issue.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageAssetIssues = defineQuery<{ readonly grid: PageRequest }, PageResult<AssetIssueDto>>('hr.page-asset-issues.v1')
/** İzin: hr.asset-issue.read */
export const GetAssetIssue = defineQuery<{ readonly id: string }, AssetIssueDto>('hr.get-asset-issue.v1')
/** İzin: hr.asset-issue.create */
export const CreateAssetIssue = defineCommand<AssetIssueInput, AssetIssueDto>('hr.create-asset-issue.v1')
/** İzin: hr.asset-issue.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateAssetIssue = defineCommand<
  AssetIssueInput & { readonly id: string; readonly version: number },
  AssetIssueDto
>('hr.update-asset-issue.v1')
/** İzin: hr.asset-issue.delete */
export const DeleteAssetIssue = defineCommand<{ readonly id: string }, void>('hr.delete-asset-issue.v1')

export type AssetIssueStatus = 'draft' | 'issued' | 'returned' | 'lost'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const AssetIssueMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Hazırlık' },
    { id: 'issued', label: 'Personelde', tone: 'info' },
    { id: 'returned', label: 'İade alındı', tone: 'success' },
    { id: 'lost', label: 'Kayıp ya da hasarlı', tone: 'danger', aside: true },
  ],
  transitions: [
    { id: 'issue', label: 'Teslim et', from: ['draft'], to: 'issued', group: 'Süreç' },
    { id: 'return', label: 'İade al', from: ['issued'], to: 'returned', group: 'Süreç' },
    { id: 'lose', label: 'Kayıp ya da hasarlı', from: ['issued'], to: 'lost', group: 'Süreç' },
  ],
} as const satisfies {
  initial: AssetIssueStatus
  states: ReadonlyArray<{ id: AssetIssueStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly AssetIssueStatus[]; to: AssetIssueStatus; group: string }>
})

/** İzin: hr.asset-issue.issue. Teslim et: draft → issued */
export const IssueAssetIssue = defineCommand<{ readonly id: string; readonly version: number }, AssetIssueDto>(
  'hr.issue-asset-issue.v1'
)

/** İzin: hr.asset-issue.return. İade al: issued → returned */
export const ReturnAssetIssue = defineCommand<{ readonly id: string; readonly version: number; readonly returnedOn: string; readonly returnCondition?: string }, AssetIssueDto>(
  'hr.return-asset-issue.v1'
)

/** İzin: hr.asset-issue.lose. Kayıp ya da hasarlı: issued → lost */
export const LoseAssetIssue = defineCommand<{ readonly id: string; readonly version: number; readonly returnedOn: string; readonly returnCondition: string }, AssetIssueDto>(
  'hr.lose-asset-issue.v1'
)
/** İzin: hr.asset-issue.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListAssetIssueLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('hr.list-asset-issue-link-choices.v1')
export interface AssetIssueTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: hr.asset-issue.read. Kaydın geçmişi, en yeni önce. */
export const GetAssetIssueTimeline = defineQuery<{ readonly id: string }, AssetIssueTimelineItem[]>('hr.get-asset-issue-timeline.v1')
/** İzin: hr.asset-issue.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetAssetIssueCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'hr.get-asset-issue-custom-fields.v1'
)
