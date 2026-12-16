/**
 * Tipli servis anahtarı (PDF 3.4: "token tabanlı; string ile serbest kayıt yok").
 * L0'da durur ki hem Module SDK hem DI container aynı token'ı kullanabilsin.
 */
export class Token<T> {
  declare readonly __type: T
  readonly description: string
  readonly id: symbol

  constructor(description: string) {
    this.description = description
    this.id = Symbol(description)
  }

  toString(): string {
    return `Token(${this.description})`
  }
}
