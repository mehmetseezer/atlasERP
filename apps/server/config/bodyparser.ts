import { defineConfig } from '@adonisjs/core/bodyparser'
import { uploadRoutes } from '../http/upload_routes.ts'

/** Kurulumun dosya sınırı (config/atlas.ts → uploadMaxMb); aynı istekte birden çok dosya gelebilir. */
const uploadMaxMb = Number(process.env.ATLAS_UPLOAD_MAX_MB) || 20

/** PDF 8.4 adım 3 / 8.10: body limiti → 413. */

const bodyParserConfig = defineConfig({
  allowedMethods: ['POST', 'PUT', 'PATCH', 'DELETE'],
  form: {
    convertEmptyStringsToNull: true,
    trimWhitespaces: true,
    limit: '1mb',
    // Varsayılan 1000 alan sınırı aşılınca fazlası sessizce düşer; satırlı belgede satır kaybolur.
    // 20'den uzun `alan[]` listesi diziye değil nesneye çevrilir ve boş okunur; rolün bütün izinleri silinirdi.
    queryString: { parameterLimit: 20_000, arrayLimit: 20_000 },
    types: ['application/x-www-form-urlencoded'],
  },
  json: {
    convertEmptyStringsToNull: true,
    trimWhitespaces: true,
    limit: '1mb',
    types: ['application/json', 'application/vnd.api+json', 'application/csp-report'],
  },
  multipart: {
    autoProcess: uploadRoutes,
    convertEmptyStringsToNull: true,
    trimWhitespaces: true,
    processManually: [],
    limit: `${uploadMaxMb * 2 + 1}mb`,
    types: ['multipart/form-data'],
  },
})

export default bodyParserConfig
