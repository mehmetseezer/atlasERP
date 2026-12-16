import type { Order } from '../../domain/models/order.ts'
import type { ProductCatalog } from '../ports/product-catalog.ts'
export type ConfirmOrder = { order: Order; catalog: ProductCatalog }
