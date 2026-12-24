import { describe, expect, it } from 'vitest'
import { flattenMenusForSearch, resolveActiveModule, type ShellMenu } from '../http/shell.ts'

function menu(id: string, route: string, children: ShellMenu[] = []): ShellMenu {
  return { id, name: id, icon: '', route, sequence: 0, module: 'm', children }
}

const menus = [
  menu('notes', '/example/notes'),
  menu('admin', '/base/users', [
    menu('access', '/base/users', [menu('users', '/base/users'), menu('roles', '/base/roles')]),
    menu('org', '/base/companies', [menu('companies', '/base/companies')]),
  ]),
]

describe('resolveActiveModule', () => {
  it('alt menü rotası da modülü seçer', () => {
    expect(resolveActiveModule(menus, '/base/companies/new')?.id).toBe('admin')
    expect(resolveActiveModule(menus, '/base/roles/42?x=1')?.id).toBe('admin')
  })

  it('modül rotası ve eşleşmeyen yol', () => {
    expect(resolveActiveModule(menus, '/example/notes')?.id).toBe('notes')
    expect(resolveActiveModule(menus, '/')).toBeNull()
    expect(resolveActiveModule(menus, '/base/usersx')).toBeNull()
  })
})

describe('flattenMenusForSearch', () => {
  it('SVG ikonlu modül için ikon sınıfı verir (sekmeler ve son kullanılanlar)', () => {
    const child = { ...menu('ws', '/sales'), icon: 'ti ti-layout-dashboard' }
    const other = { ...menu('orders', '/sales/orders'), icon: 'ti ti-list' }
    const icons = (m: ShellMenu) => flattenMenusForSearch([m]).map((x) => x.icon)
    expect(icons({ ...menu('sales', '/sales', [other, child]), icon: 'svg:sales' })[0]).toBe('ti ti-layout-dashboard')
    expect(icons({ ...menu('sales', '/x', [other]), icon: 'svg:sales' })[0]).toBe('ti ti-list')
    expect(icons({ ...menu('notes', '/notes'), icon: 'svg:example' })).toEqual(['ti ti-apps'])
  })
})
