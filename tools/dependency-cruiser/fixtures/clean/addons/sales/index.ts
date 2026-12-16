import type { ModuleId } from '../../packages/sdk/src/index.ts'
import type { Adapter } from './infrastructure/adapters/product-catalog.adapter.ts'
import type { Route } from './presentation/http/routes.ts'
export type Composition = { id: ModuleId; adapter: Adapter; route: Route }
