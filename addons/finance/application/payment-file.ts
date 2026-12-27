// i18n:off — bankaya giden dosya
/** Banka ödeme talimatı: ISO 20022 pain.001.001.03 ve bankaların toplu ödeme ekranlarına aktarılabilen CSV. */
import { Money } from '@atlas/kernel'
import { toCsv } from '@atlas/sdk'

export interface PaymentFile {
  readonly number: string
  readonly date: string
  readonly createdAt: string
  readonly currency: string
  readonly debtor: { readonly name: string; readonly iban: string }
  readonly payments: ReadonlyArray<{ readonly number: string; readonly name: string; readonly iban: string; readonly amount: string; readonly description: string }>
}

const xml = (text: string, max: number) =>
  text.slice(0, max).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)

export function pain001(f: PaymentFile): string {
  const total = f.payments.reduce((s, p) => s.add(Money.parse(p.amount, f.currency)), Money.zero(f.currency)).toDecimalString()
  const count = f.payments.length
  const payments = f.payments.map(
    (p) => `      <CdtTrfTxInf>
        <PmtId><EndToEndId>${xml(p.number, 35)}</EndToEndId></PmtId>
        <Amt><InstdAmt Ccy="${f.currency}">${p.amount}</InstdAmt></Amt>
        <Cdtr><Nm>${xml(p.name, 70)}</Nm></Cdtr>
        <CdtrAcct><Id><IBAN>${p.iban}</IBAN></Id></CdtrAcct>
        <RmtInf><Ustrd>${xml(p.description, 140)}</Ustrd></RmtInf>
      </CdtTrfTxInf>`
  )
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03">
  <CstmrCdtTrfInitn>
    <GrpHdr>
      <MsgId>${xml(f.number, 35)}</MsgId>
      <CreDtTm>${f.createdAt.slice(0, 19)}</CreDtTm>
      <NbOfTxs>${count}</NbOfTxs>
      <CtrlSum>${total}</CtrlSum>
      <InitgPty><Nm>${xml(f.debtor.name, 70)}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${xml(f.number, 35)}</PmtInfId>
      <PmtMtd>TRF</PmtMtd>
      <NbOfTxs>${count}</NbOfTxs>
      <CtrlSum>${total}</CtrlSum>
      <ReqdExctnDt>${f.date}</ReqdExctnDt>
      <Dbtr><Nm>${xml(f.debtor.name, 70)}</Nm></Dbtr>
      <DbtrAcct><Id><IBAN>${f.debtor.iban}</IBAN></Id><Ccy>${f.currency}</Ccy></DbtrAcct>
      <DbtrAgt><FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId></DbtrAgt>
${payments.join('\n')}
    </PmtInf>
  </CstmrCdtTrfInitn>
</Document>
`
}

export const paymentCsv = (f: PaymentFile): string =>
  toCsv(
    ['Alıcı', 'IBAN', 'Tutar', 'Para birimi', 'Tarih', 'Açıklama', 'Ödeme no'],
    f.payments.map((p) => [p.name, p.iban, p.amount.replace('.', ','), f.currency, f.date, p.description, p.number])
  )
