import type { GetProductV1 } from '../../../product/contracts/queries/get-product.v1.ts'
import type { ProductCatalog } from '../../application/ports/product-catalog.ts'
export type Adapter = ProductCatalog & { query?: GetProductV1 }
