/**
 * Satış ekipleri sales modülünde yönetilir (Modül Kitapçığı crm, "Yetkiler": "ekibinin kayıtları"). Ekip lideri üyelerinin
 * aday, fırsat ve aktivitelerini görür, kaydı üyelerine verebilir. infrastructure/adapters/teams.ts bağlar.
 */
export interface SalesTeam {
  readonly teamId: string
  readonly code: string
  readonly name: string
  readonly leaderId: string | null
  readonly userIds: readonly string[]
}

export interface TeamDirectory {
  teams(): Promise<readonly SalesTeam[]>
  /** Kişinin yönettiği ekiplerin üyeleri */
  ledBy(userId: string): Promise<readonly string[]>
}
