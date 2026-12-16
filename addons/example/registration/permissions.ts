import type { PermissionRegistry } from '@atlas/sdk'

export const ExamplePermissions = {
  read: 'example.note.read',
  create: 'example.note.create',
} as const

export function registerPermissions(permissions: PermissionRegistry): void {
  permissions.define(ExamplePermissions.read, { label: 'Notları görüntüle' })
  permissions.define(ExamplePermissions.create, { label: 'Not oluştur' })
}
