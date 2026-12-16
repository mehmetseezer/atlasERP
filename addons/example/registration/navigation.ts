import type { NavigationRegistry } from '@atlas/sdk'

/** Kabuk menüsü (PDF 4.3 registration/navigation.ts); öğe route'un iznini devralır. */
export function registerNavigation(navigation: NavigationRegistry): void {
  navigation.add({ id: 'notes', label: 'Örnek Notlar', icon: 'ti ti-notes', route: 'notes.index', order: 900 })
}
