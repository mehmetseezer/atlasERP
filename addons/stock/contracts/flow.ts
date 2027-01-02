/** Adımlı sevk ve kabul (Modül Kitapçığı stock, "iki/üç adımlı akış"; ADR-0043): toplama, paketleme, yerleştirme. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { TransferDto, TransferStatus, TransferType, ValidateLineInput } from './transfer.ts'

export interface PackageDto {
  readonly id: string
  readonly number: string
  /** Kilogram; girilmediyse '' */
  readonly weight: string
  readonly lines: ReadonlyArray<{ readonly transferLineId: string; readonly variantCode: string; readonly variantName: string; readonly qty: string; readonly uomCode: string }>
}

/** Toplama listesinin satırı: hangi üründen, hangi lokasyondan, ne kadar */
export interface PickTaskDto {
  readonly transferId: string
  readonly transferNo: string
  readonly warehouseId: string
  readonly scheduledDate: string
  readonly sourceNo: string
  readonly variantCode: string
  readonly variantName: string
  readonly locationPath: string
  readonly lotCode: string | null
  /** Stok biriminde */
  readonly qty: string
  readonly uomCode: string
}

export interface FlowTransferDto {
  readonly id: string
  readonly number: string
  readonly warehouseId: string
  readonly scheduledDate: string
  readonly sourceNo: string
  readonly partnerId: string | null
  readonly type: TransferType
  readonly status: TransferStatus
  readonly lineCount: number
  readonly packageCount: number
}

export interface WarehouseWorkDto {
  /** Gelecek mal: açık mal kabul ve müşteri iadeleri, başka depodan yola çıkmış mal */
  readonly receive: ReadonlyArray<FlowTransferDto & { readonly fromTransit: boolean }>
  /** Toplama bekleyen sevk emirleri */
  readonly pickOrders: readonly FlowTransferDto[]
  /** Rezerve edilmiş, henüz toplanmamış sevkler; lokasyon sırasıyla */
  readonly pick: readonly PickTaskDto[]
  /** Üç adımlı depoda toplanmış, kolilenmemiş sevkler */
  readonly pack: readonly FlowTransferDto[]
  /** Yola çıkmayı bekleyenler: sevk alanındakiler, tek adımlı sevkler, tedarikçiye iade ve başka depoya gidecek mal */
  readonly ship: readonly FlowTransferDto[]
  /** Kabul edilmiş, kontrol ya da raf bekleyen mallar */
  readonly putaway: ReadonlyArray<FlowTransferDto & { readonly stage: 'inspect' | 'putaway'; readonly originNo: string }>
}

/** İzin: stock.transfer.read. Depo ekibinin sıradaki işleri. */
export const GetWarehouseWork = defineQuery<{ readonly warehouseId?: string }, WarehouseWorkDto>('stock.get-warehouse-work.v1')
/** İzin: stock.transfer.read. Seçilen çıkış emirlerinin ayrılmış malı, raf sırasıyla: birden çok emir tek turda toplanır. */
export const GetPickList = defineQuery<{ readonly ids: readonly string[] }, PickTaskDto[]>('stock.get-pick-list.v1')
/** İzin: stock.transfer.read */
export const ListPackages = defineQuery<{ readonly transferId: string }, PackageDto[]>('stock.list-packages.v1')

/**
 * İzin: stock.transfer.validate. Adımlı sevkte malı raftan sevk alanına taşır; satır verilmezse talebin tamamı.
 * Bulunamayan miktar toplanmaz, sevkte kalan için yeni emir açılır.
 */
export const PickTransfer = defineCommand<{ readonly id: string; readonly lines?: readonly ValidateLineInput[] }, TransferDto>('stock.pick-transfer.v1')
/** İzin: stock.transfer.validate. Toplanan malı geldiği raflara geri koyar, kolileri bozar. */
export const UndoPick = defineCommand<{ readonly id: string }, TransferDto>('stock.undo-pick.v1')
/** İzin: stock.transfer.validate. Koli kapatır; satır verilmezse kolilenmemiş miktarın tamamı girer. */
export const AddPackage = defineCommand<
  { readonly transferId: string; readonly weight?: string; readonly lines?: ReadonlyArray<{ readonly lineId: string; readonly qty: string }> },
  PackageDto
>('stock.add-package.v1')
/** İzin: stock.transfer.validate. Sevk edilmemiş emrin kolisini bozar. */
export const RemovePackage = defineCommand<{ readonly id: string }, void>('stock.remove-package.v1')
