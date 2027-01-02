/** Emanet malın sahipleri (contacts, isteğe bağlı). */
export interface Partner {
  readonly id: string
  readonly name: string
}

export interface Partners {
  /** Etkin cariler; `ids` verilirse yalnızca onlar, pasif olanlar dahil. Cariler okunamıyorsa undefined */
  list(ids?: readonly string[]): Promise<readonly Partner[] | undefined>
}
