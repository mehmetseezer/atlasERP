import { defineConfig, stores } from '@adonisjs/limiter'

/**
 * PDF 8.4 adım 3: rate limit → 429. Faz A tek process olduğu için bellek
 * deposu yeterlidir; çok instance (Faz C) için veritabanı/redis deposu gerekir.
 */
const limiterConfig = defineConfig({
  default: 'memory',
  stores: {
    memory: stores.memory({}),
  },
})

export default limiterConfig

declare module '@adonisjs/limiter/types' {
  export interface LimitersList extends InferLimiters<typeof limiterConfig> {}
}
