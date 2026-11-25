import { test } from '@japa/runner'
import { RestIntegratorProvider } from '../../addons/invoicing/providers/rest_integrator_provider.ts'
import { EInvoiceHubService } from '../../addons/invoicing/services/einvoice_hub_service.ts'
import { IntegratorNotConfiguredError } from '../../addons/invoicing/errors.ts'
import type Invoice from '../../addons/invoicing/models/invoice.ts'

test.group('Phase B: Production Mock Elimination & Integrator Guards', () => {
  test('B1: RestIntegratorProvider rejects unconfigured calls instead of returning simulated success', async ({
    assert,
  }) => {
    const provider = new RestIntegratorProvider()
    const fakeInvoice = { uuid: 'test-uuid', profileId: 'TICARIFATURA' } as Invoice

    await assert.rejects(
      () => provider.sendInvoice(fakeInvoice, '<Invoice />'),
      IntegratorNotConfiguredError
    )
    await assert.rejects(() => provider.getInvoiceStatus('test-uuid'), IntegratorNotConfiguredError)
    await assert.rejects(
      () => provider.cancelInvoice('test-uuid', 'error'),
      IntegratorNotConfiguredError
    )
    await assert.rejects(() => provider.lookupRecipient('1234567890'), IntegratorNotConfiguredError)
  })

  test('B2: EInvoiceHubService refuses mock provider when NODE_ENV=production', async ({
    assert,
  }) => {
    const prevNodeEnv = process.env.NODE_ENV
    try {
      process.env.NODE_ENV = 'production'
      const hub = new EInvoiceHubService()
      assert.throws(() => hub.getProvider('mock'), IntegratorNotConfiguredError)
    } finally {
      process.env.NODE_ENV = prevNodeEnv
    }
  })
})
