import { describe, expect, it } from 'vitest'
import { ConfigError, defineConfig, loadConfig } from '../src/index.ts'

const schema = defineConfig({
  env: { type: 'enum', env: 'NODE_ENV', values: ['development', 'test', 'production'], default: 'development' },
  port: { type: 'number', env: 'PORT', default: 3333, min: 1, max: 65535 },
  dbFile: { type: 'string', env: 'DB_FILE' },
  appKey: { type: 'string', env: 'APP_KEY', secret: true },
  embeddedWorker: { type: 'boolean', env: 'EMBEDDED_WORKER', default: true },
  sentry: { type: 'string', env: 'SENTRY_DSN', optional: true },
})

describe('loadConfig', () => {
  it('değerleri tipine göre çözer, dondurur ve gizlileri maskeler', () => {
    const cfg = loadConfig(schema, { PORT: '8080', DB_FILE: 'var/atlas.db', APP_KEY: 's3cr3t', EMBEDDED_WORKER: 'off' })
    expect(cfg.values).toMatchObject({ env: 'development', port: 8080, dbFile: 'var/atlas.db', embeddedWorker: false })
    expect(cfg.values.sentry).toBeUndefined()
    expect(Object.isFrozen(cfg.values)).toBe(true)
    expect(cfg.redacted().appKey).toBe('***')
  })

  it('eksik ve hatalı değerlerin hepsini tek hatada raporlar', () => {
    try {
      loadConfig(schema, { PORT: 'abc', NODE_ENV: 'staging' })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError)
      const paths = (error as ConfigError).issues.map((i) => i.path).sort()
      expect(paths).toEqual(['APP_KEY', 'DB_FILE', 'NODE_ENV', 'PORT'])
      expect((error as Error).message).not.toContain('s3cr3t')
    }
  })
})
