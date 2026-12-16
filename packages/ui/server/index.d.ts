/** Host tarafı Edge entegrasyonu tipleri (index.js). */
export declare const UI_DISK: 'ui'
export declare const uiViewsPath: string
export declare const uiViewGlobals: Record<string, (...args: never[]) => unknown>
export declare function mountUi<T extends { mount: (disk: string, path: string) => unknown; global: (key: string, value: unknown) => unknown }>(
  edge: T
): T
export declare function resolveIcon(value: unknown): string
export declare function buildExportUrl(...args: unknown[]): string
export declare function buildPaginationUrl(...args: unknown[]): string
export declare function getPaginationPages(...args: unknown[]): unknown[]
