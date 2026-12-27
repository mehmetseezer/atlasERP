/** Perakende raporları ve çalışma alanı. */
import { translated } from '@atlas/kernel'
import { defineQuery } from '@atlas/sdk'

export const PosReportOptions = translated([
  { value: 'registers', label: 'Mağaza ve kasa satış özeti' },
  { value: 'hours', label: 'Saatlik satış' },
  { value: 'payments', label: 'Ödeme yöntemi dağılımı' },
  { value: 'cashiers', label: 'Kasiyer performansı' },
  { value: 'differences', label: 'Kasa farkları' },
  { value: 'returns', label: 'İade raporu' },
  { value: 'products', label: 'En çok satan ürünler' },
] as const)
export type PosReportKind = (typeof PosReportOptions)[number]['value']

export interface PosReportDto {
  readonly columns: ReadonlyArray<{ readonly label: string; readonly type: 'text' | 'date' | 'int' | 'decimal' | 'money' | 'percent' }>
  /** Boş hücre: değer yok */
  readonly rows: ReadonlyArray<{ readonly link?: { readonly kind: 'shift' | 'receipt'; readonly id: string }; readonly cells: readonly string[] }>
  /** Boşsa toplam satırı yoktur */
  readonly totals: readonly string[]
  readonly notes: readonly string[]
}
/** İzin: pos.report.read. Bütün mağazaları görme izni yoksa kullanıcının mağazaları. En çok 366 günlük dönem. */
export const RunPosReport = defineQuery<{ readonly kind: PosReportKind; readonly from: string; readonly to: string; readonly storeId?: string }, PosReportDto>('pos.run-report.v1')

export interface PosOverviewDto {
  readonly today: { readonly receipts: number; readonly sales: string; readonly returns: string }
  readonly openShifts: ReadonlyArray<{ readonly id: string; readonly number: string; readonly register: string; readonly cashier: string; readonly openedAt: string }>
  /** Finansa aktarılamayan ya da aktarımı süren vardiyalar */
  readonly waiting: ReadonlyArray<{ readonly id: string; readonly number: string; readonly register: string; readonly error: string }>
  /** Kontrol notu olan son fişler: çevrim dışı fiyat farkı, eksik fiş no gibi */
  readonly review: ReadonlyArray<{ readonly id: string; readonly number: string; readonly note: string; readonly on: string }>
}
/** İzin: pos.workspace.read. Vardiya ve fişleri göremeyen kullanıcıda boştur. */
export const GetPosOverview = defineQuery<Record<string, never>, PosOverviewDto | null>('pos.get-overview.v1')

type Name = { readonly value: string; readonly label: string }
/** İzin: pos.workspace.read. Listelerde gösterilen adlar; pasif kayıtlar da vardır. Kasiyerin değeri kullanıcı kimliğidir. */
export const ListPosNames = defineQuery<Record<string, never>, { readonly stores: readonly Name[]; readonly registers: readonly Name[]; readonly cashiers: readonly Name[] }>('pos.list-names.v1')
