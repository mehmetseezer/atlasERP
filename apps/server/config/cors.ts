import env from '../start/env.ts'
import { defineConfig } from '@adonisjs/cors'

/** PDF 8.10: yalnızca izinli origin listesi; varsayılan boş (çapraz origin isteği yok). */
const origins = (env.get('CORS_ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

const corsConfig = defineConfig({
  enabled: true,
  origin: origins,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
  headers: true,
  exposeHeaders: [],
  credentials: true,
  maxAge: 90,
})

export default corsConfig
