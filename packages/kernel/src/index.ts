/**
 * @atlas/kernel — L0 Shared Kernel (Bölüm 3.1).
 *
 * Saf, framework'süz tipler. Bu paket hiçbir şey import etmez: ne başka bir
 * @atlas paketi, ne npm paketi, ne de node builtin'leri (arch:check denetler).
 */

/** Başarılı ya da başarısız bir işlemin sonucu. */
export type Result<T, E = Error> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E }

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value })
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error })
