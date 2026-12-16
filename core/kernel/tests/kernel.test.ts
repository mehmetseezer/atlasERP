import { describe, expect, it } from 'vitest'
import { BootError, Container, Kernel, Logger, type KernelPhase } from '../src/index.ts'

const silent = new Logger({ sink: () => {} })

function phase(name: string, log: string[], opts: { fail?: boolean; profiles?: KernelPhase['profiles'] } = {}): KernelPhase {
  return {
    name,
    ...(opts.profiles ? { profiles: opts.profiles } : {}),
    start: async () => {
      log.push(`start:${name}`)
      if (opts.fail) throw new Error(`${name} patladı`)
    },
    stop: async () => {
      log.push(`stop:${name}`)
    },
  }
}

describe('Kernel', () => {
  it('adımları sırayla başlatır, profil dışı adımı atlar, ters sırayla kapatır', async () => {
    const log: string[] = []
    const kernel = new Kernel({ profile: 'console', container: new Container(), logger: silent })
    kernel
      .use(phase('config', log))
      .use(phase('database', log))
      .use(phase('http', log, { profiles: ['http'] }))
      .use(phase('modules', log))
    await kernel.boot()
    expect(kernel.state).toBe('READY')
    await kernel.shutdown()
    await kernel.shutdown()
    expect(kernel.state).toBe('STOPPED')
    expect(log).toEqual([
      'start:config',
      'start:database',
      'start:modules',
      'stop:modules',
      'stop:database',
      'stop:config',
    ])
  })

  it('bir adım başarısızsa READY olmaz ve başlamış adımları geri kapatır', async () => {
    const log: string[] = []
    const kernel = new Kernel({ profile: 'http', container: new Container(), logger: silent })
    kernel.use(phase('config', log)).use(phase('database', log, { fail: true })).use(phase('modules', log))
    await expect(kernel.boot()).rejects.toBeInstanceOf(BootError)
    expect(kernel.state).toBe('FAILED')
    expect(log).toEqual(['start:config', 'start:database', 'stop:config'])
  })
})
