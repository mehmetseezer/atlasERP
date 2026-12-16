import env from '../start/env.ts'
import { defineConfig, targets } from '@adonisjs/core/logger'

/**
 * AdonisJS'in kendi logger'ı yalnızca çerçeve içi mesajlar içindir. Atlas
 * logları Core'un yapılandırılmış logger'ından (correlation_id, company_id,
 * actor_id, gizli alan maskeleme) yazılır (PDF 3.4).
 */
const loggerConfig = defineConfig({
  default: 'app',
  loggers: {
    app: {
      enabled: true,
      name: 'atlas-http',
      level: env.get('LOG_LEVEL', 'info'),
      redact: { paths: ['password', '*.password', 'headers.cookie', 'headers.authorization', '_csrf'], censor: '[REDACTED]' },
      transport: { targets: [targets.file({ destination: 1 })] },
    },
  },
})

export default loggerConfig

declare module '@adonisjs/core/types' {
  export interface LoggersList extends InferLoggers<typeof loggerConfig> {}
}
