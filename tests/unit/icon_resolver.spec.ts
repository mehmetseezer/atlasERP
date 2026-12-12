import { test } from '@japa/runner'
import { resolveIcon } from '../../app/core/utils/icon_resolver.ts'

test.group('Atlas Icon Engine — Hybrid Multi-Format Icon Resolver', () => {
  test('resolves svg:<slug>, img:<path>, direct asset URLs, Tabler classes & rejects unsafe paths', ({
    assert,
  }) => {
    const svgMod = resolveIcon('svg:helpdesk', { alt: 'Helpdesk' })
    assert.deepEqual(svgMod, {
      kind: 'svg',
      src: '/addon-assets/helpdesk/icon.svg',
      alt: 'Helpdesk',
    })

    const addonPng = resolveIcon('addon:custom_erp/logo.png', { alt: 'Custom Addon' })
    assert.deepEqual(addonPng, {
      kind: 'image',
      src: '/addon-assets/custom_erp/logo.png',
      alt: 'Custom Addon',
    })

    const pngImg = resolveIcon('img:/uploads/custom/erp.png', { alt: 'Custom' })
    assert.deepEqual(pngImg, {
      kind: 'image',
      src: '/uploads/custom/erp.png',
      alt: 'Custom',
    })

    const directWebp = resolveIcon('/icons/custom/logo.webp')
    assert.equal(directWebp.kind, 'image')
    assert.equal(directWebp.src, '/icons/custom/logo.webp')

    const tabler = resolveIcon('ti ti-headset')
    assert.deepEqual(tabler, {
      kind: 'tabler',
      className: 'ti ti-headset',
      alt: '',
    })

    // Path traversal & XSS injection must safely fall back
    const traversal = resolveIcon('img:/uploads/../../etc/passwd')
    assert.equal(traversal.kind, 'tabler')
    assert.equal(traversal.className, 'ti ti-apps')

    const xss = resolveIcon('svg:sales"><script>alert(1)</script>')
    assert.equal(xss.kind, 'tabler')
    assert.equal(xss.className, 'ti ti-apps')
  })
})
