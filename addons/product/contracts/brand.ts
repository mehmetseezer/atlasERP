/** Markalar sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface BrandDto {
  readonly id: string
  readonly name: string
  readonly website: string
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface BrandInput {
  readonly name: string
  readonly website?: string
  readonly isActive?: boolean
}

/** İzin: product.product.read */
export const ListBrands = defineQuery<Record<string, never>, BrandDto[]>('product.list-brands.v1')
/** İzin: product.product.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageBrands = defineQuery<{ readonly grid: PageRequest }, PageResult<BrandDto>>('product.page-brands.v1')
/** İzin: product.product.read */
export const GetBrand = defineQuery<{ readonly id: string }, BrandDto>('product.get-brand.v1')
/** İzin: product.settings.manage */
export const CreateBrand = defineCommand<BrandInput, BrandDto>('product.create-brand.v1')
/** İzin: product.settings.manage. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateBrand = defineCommand<
  BrandInput & { readonly id: string; readonly version: number },
  BrandDto
>('product.update-brand.v1')
/** İzin: product.settings.manage */
export const DeleteBrand = defineCommand<{ readonly id: string }, void>('product.delete-brand.v1')
