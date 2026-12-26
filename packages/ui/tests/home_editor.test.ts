import { describe, expect, it } from 'vitest'
// @ts-expect-error tarayıcı JS'i; tip bildirimi yok
import { layoutOf } from '../js/components/home_editor.js'

describe('ana sayfa düzenleyicisi', () => {
  it('kutuların sırasını ve ayarlarını düzene çevirir', () => {
    const cells = [
      { dataset: { widget: 'crm.my-activities', kind: 'list', size: 'large', rows: '10', links: '[]' } },
      { dataset: { widget: 'platform.links', kind: 'links', size: 'medium', rows: '0', links: '["/crm/leads"]' } },
      { dataset: { widget: 'sales.month-sales', kind: 'stat', size: 'small', rows: '0', links: '[]' } },
    ]
    expect(layoutOf(cells)).toEqual({
      items: [
        { id: 'crm.my-activities', size: 'large', rows: 10 },
        { id: 'platform.links', size: 'medium', links: ['/crm/leads'] },
        { id: 'sales.month-sales', size: 'small' },
      ],
    })
  })
})
