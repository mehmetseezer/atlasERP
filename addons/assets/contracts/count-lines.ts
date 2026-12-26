/** Sayım satırları (elle yazıldı): etiket okutma, elle işaretleme, fark ve yer düzeltme. */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type CountResult = 'pending' | 'found' | 'unexpected' | 'missing'
export interface CountLineDto {
  readonly id: string
  readonly assetId: string
  readonly code: string
  readonly name: string
  readonly serialNo: string
  readonly barcode: string
  readonly expectedLocationId: string | null
  readonly result: CountResult
  readonly note: string
}

/** İzin: assets.count.read */
export const GetCountLines = defineQuery<{ readonly id: string }, CountLineDto[]>('assets.get-count-lines.v1')
/** İzin: assets.count.update. Etiket, kod ya da seri numarası; listede olmayan kıymet "beklenmeyen" olarak eklenir. */
export const ScanCountAsset = defineCommand<{ readonly id: string; readonly code: string }, CountLineDto>('assets.scan-count-asset.v1')
/** İzin: assets.count.update. Elle işaretleme; verilmeyen satır değişmez. */
export const SaveCountLines = defineCommand<
  { readonly id: string; readonly lines: ReadonlyArray<{ readonly id: string; readonly found: boolean; readonly note?: string }> },
  void
>('assets.save-count-lines.v1')
/** İzin: assets.transfer.create. Başka yerde görünen kıymetler için sayım yerine transfer taslağı açar; kimliğini döner. */
export const OpenCountTransfer = defineCommand<{ readonly id: string }, { readonly transferId: string }>('assets.open-count-transfer.v1')
