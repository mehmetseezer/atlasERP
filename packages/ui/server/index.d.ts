/** Host tarafı Edge entegrasyonu tipleri (index.js). */
export declare const UI_DISK: 'ui'
export declare const uiViewsPath: string
export declare const uiViewGlobals: Record<string, (...args: never[]) => unknown>
export declare function mountUi<T extends { mount: (disk: string, path: string) => unknown; global: (key: string, value: unknown) => unknown }>(
  edge: T,
  options?: { translate?: (text: string, params?: Readonly<Record<string, unknown>>) => string; stored?: (text: string) => string; locale?: () => string; formats?: Record<string, (...args: never[]) => unknown> }
): T
/** Şablondaki sabit metinleri çeviri çağrısına çevirir (ADR-0064). */
export declare function markTemplate(source: string, collect?: (text: string) => void): string
/** Şablondaki kaynak metinler */
export declare function templateMessages(source: string): string[]
export declare const TEXT_PROPS: RegExp
export declare const TECHNICAL_PROPS: RegExp
export declare function isUiText(value: string, prop: string | undefined): boolean
export declare function placeholderName(expression: string, taken: Set<string>): string
export declare function quote(value: string): string
export declare function resolveIcon(value: unknown): string
export declare function buildExportUrl(...args: unknown[]): string
export declare function buildPaginationUrl(...args: unknown[]): string
export declare function getPaginationPages(...args: unknown[]): unknown[]
