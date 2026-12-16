import { describe, expect, it } from 'vitest'
import { userPrincipal } from '@atlas/kernel'
import { ExecutionContext, Logger } from '../src/index.ts'

describe('Logger', () => {
  it('bağlam alanlarını ekler ve gizli alanları maskeler', () => {
    const lines: string[] = []
    const ctx = new ExecutionContext()
    const logger = new Logger({ sink: (l) => lines.push(l), context: ctx, secretKeys: ['appKey'] })
    ctx.run({ correlationId: 'c-1', companyId: 'co-1', principal: userPrincipal('u-1') }, () => {
      logger.info('giriş', { password: 'x', nested: { token: 'y', appKey: 'z', ok: 1 } })
    })
    logger.debug('görünmez')
    expect(lines).toHaveLength(1)
    const entry = JSON.parse(lines[0]!)
    expect(entry).toMatchObject({
      level: 'info',
      msg: 'giriş',
      correlation_id: 'c-1',
      company_id: 'co-1',
      actor_id: 'u-1',
      password: '***',
      nested: { token: '***', appKey: '***', ok: 1 },
    })
  })
})
