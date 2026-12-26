/**
 * E-posta erişimi (dış I/O). Yalnızca arka plan işlerinde bulunur: gönderim ve posta kutusu okuma
 * transaction dışında kalır (PDF 3.7). Manifest'te "mail" kabiliyeti ister.
 */
export interface OutgoingMail {
  readonly to: string
  readonly subject: string
  /** Düz metin gövde */
  readonly text: string
  /** Gönderen adı; adres her zaman kurulumun ATLAS_MAIL_FROM adresidir */
  readonly fromName?: string
  /** Yanıtların gideceği adres */
  readonly replyTo?: string
  /** Köşeli ayraçlarıyla: `<...@...>` */
  readonly messageId?: string
  readonly inReplyTo?: string
  readonly references?: readonly string[]
  /** Kendiliğinden gönderilen ileti: karşı tarafın otomatik yanıtlayıcıları buna yanıt vermez */
  readonly automatic?: boolean
  readonly attachments?: ReadonlyArray<{ readonly name: string; readonly mime: string; readonly data: Uint8Array }>
}

export interface MailboxAccount {
  readonly host: string
  /** 993 doğrudan TLS'tir; öbür kapılarda STARTTLS zorunludur */
  readonly port: number
  readonly user: string
  readonly password: string
}

/** Posta kutusunda kalınan yer. `validity` değişirse sunucu iletileri yeniden numaralamıştır. */
export interface MailboxCursor {
  readonly validity: string
  readonly uid: number
}

export interface IncomingMail {
  readonly uid: number
  /** Köşeli ayraçlarıyla; iletide yoksa '' */
  readonly messageId: string
  readonly inReplyTo: string
  readonly references: readonly string[]
  readonly fromAddress: string
  readonly fromName: string
  readonly subject: string
  /** Düz metin; yalnızca HTML gövde varsa metne çevrilir */
  readonly text: string
  /** Ek dosyaların adları */
  readonly attachments: readonly string[]
  /** Otomatik yanıt, toplu ileti ya da teslim edilemedi bildirimi */
  readonly automatic: boolean
}

export interface MailboxBatch {
  readonly messages: readonly IncomingMail[]
  /** Bu okumadan sonra kalınan yer */
  readonly cursor: MailboxCursor
}

export interface MailAccess {
  /** Kurulumda e-posta gönderimi açık mı (ATLAS_MAIL_TRANSPORT) */
  readonly canSend: boolean
  send(message: OutgoingMail): Promise<void>
  /**
   * INBOX'ta `cursor` sonrasındaki iletiler, eskiden yeniye, en çok 50. Kutu değiştirilmez: iletiler okundu
   * işaretlenmez ve silinmez. `cursor` yoksa ya da geçersizse ileti dönmez, yalnızca kutunun bugünkü sonu döner.
   */
  receive(account: MailboxAccount, cursor?: MailboxCursor): Promise<MailboxBatch>
}
