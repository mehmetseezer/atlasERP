# finance · Finans

## Amaç ve kapsam

İşletmenin alacak, borç ve nakit tarafını yönetir. Muhasebe bilgisi gerektirmeden kullanılabilir; genel muhasebe (`accounting`) kuruluysa her kesin kayıt olay olarak muhasebeye akar. Kapsam:

- Fatura: satış faturası, alış (satıcı) faturası, satış iade faturası, alış iade faturası, proforma (kayıt dışı), serbest meslek ve gider pusulası türleri.
- Fatura satırında vergi hesabı: KDV, tevkifat (kısmi ve tam), istisna, ÖİV, konaklama vergisi, stopaj. Hesaplama `base.ResolveTaxes` ile yapılır, oranlar parametredir.
- Cari hesap: her cari için hareket defteri (fatura, tahsilat, ödeme, çek/senet, mahsup, kur farkı, açılış), bakiye, vade ve yaşlandırma.
- Kasa: birden fazla kasa ve para birimi, kasa fişi, gün sonu.
- Banka: banka hesapları, banka hareketleri, ekstre içe aktarma (CSV, MT940, CAMT.053), otomatik eşleştirme, virman, kredi kartı ve POS hesapları.
- Çek ve senet: müşteri çeki/senedi (alınan), kendi çekimiz/senedimiz (verilen); portföy, ciro, tahsile verme, teminata verme, karşılıksız, iade; bordro ile toplu işlem.
- Tahsilat ve ödeme: tek veya çoklu fatura kapatma, kısmi kapatma, avans, ödeme planı, ödeme önerisi (vadesi gelen satıcı faturaları), ödeme talimatı dosyası.
- Kapatma (eşleştirme): fatura ile tahsilat/ödeme arasındaki bağ; FIFO otomatik kapatma.
- Kur farkı: dövizli cari hesaplarda kapatma ve dönem sonu değerlemesinde kur farkı hesaplama ve kur farkı faturası önerisi.
- Cari mutabakat ve Ba/Bs mutabakatı için cari bazında tutar listesi.
- Risk kullanımı: açık bakiye + portföydeki vadesi gelmemiş müşteri çekleri (ayar) + açık siparişler (sales sorgusu).
- Masraf faturası ve masraf merkezi dağıtımı.

## Kapsam dışı

- Yevmiye fişi, hesap planı, dönem kapanışı ve mali tablolar: `accounting`.
- e-Fatura/e-Arşiv gönderimi ve gelen e-faturanın alınması: `edocument`. Finance yalnızca faturanın içeriğini üretir.
- Bütçe ve nakit akış planlama: v1.1'de basit nakit akış raporu burada, bütçe yönetimi sonraki sürümde ayrı modül.
- Bordro ödemesi hesaplaması: `payroll`; ödeme kaydı finance komutuyla açılır.

## Bağımlılıklar

Zorunlu: `base`, `contacts`. Opsiyonel: `product` (fatura satırında ürün seçimi). Komut verdiği modül yoktur. Dinlediği olay yoktur. Faturalanacak belge sahibi modüller (`sales`, `purchase`, `project`, `pos`, `payroll`, `fleet`) finance'a komut gönderir; finance onları bilmez. Kaynak belge bağı `source` alanında (`modül`, `belge türü`, `id`, `satır id`) tutulur.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`finance_invoices`** | Fatura başlığı | `number`, `direction` (`out`, `in`), `type` (`sale`, `purchase`, `sale_return`, `purchase_return`, `freelance`, `expense_slip`), `partner_id`, `invoice_date`, `due_date`, `payment_term_id`, `currency_code`, `rate`, `subtotal`, `discount_total`, `tax_total`, `withholding_total`, `total`, `total_local`, `residual`, `status`, `supplier_invoice_no` (alışta), `return_of_invoice_id`, `dispatch_refs` (irsaliye no ve tarih listesi), `source`, `edocument_policy` (`auto`, `skip`: belge başka yolla e-belgeye çevrildi, ör. pos e-Arşiv), `address_snapshot`, `tax_profile_snapshot`, `notes`, `posted_at`, `posted_by` |
| `finance_invoice_lines` | Fatura satırı | `invoice_id`, `sequence`, `variant_id`, `description`, `qty`, `uom_id`, `unit_price`, `discount_rate`, `discount_amount`, `net_amount`, `tax_ids`, `withholding_code`, `exemption_code`, `cost_center_id`, `analytic_tags`, `account_role` (`goods`, `service`, `expense`, `asset`), `source_line` |
| `finance_invoice_taxes` | Vergi dökümü | `invoice_id`, `tax_id`, `tax_code` (GİB kodu), `base_amount`, `rate`, `amount`, `withheld_amount`, `exemption_code` |
| `finance_installments` | Vade taksitleri | `invoice_id`, `due_date`, `amount`, `residual` |
| **`finance_partner_ledger`** | Cari hareket | `partner_id`, `date`, `due_date`, `doc_type`, `doc_id`, `description`, `debit`, `credit`, `currency_code`, `amount_currency`, `rate`, `residual`, `is_opening` |
| `finance_reconciliations` | Kapatma bağı | `debit_entry_id`, `credit_entry_id`, `amount`, `amount_currency`, `fx_diff`, `date`, `auto` |
| **`finance_cashboxes`** | Kasa | `code`, `name`, `currency_code`, `responsible_user_id`, `is_active` |
| `finance_cash_entries` | Kasa fişi | `cashbox_id`, `number`, `date`, `type` (`in`, `out`, `transfer`), `partner_id`, `amount`, `purpose` (karşılığı), `description`, `status` |
| **`finance_bank_accounts`** | Banka hesabı | `bank_id`, `branch`, `iban`, `account_no`, `currency_code`, `type` (`current`, `credit_card`, `pos`, `loan`), `is_active` |
| `finance_bank_statements` | Ekstre | `bank_account_id`, `period_from`, `period_to`, `opening_balance`, `closing_balance`, `source_file_id`, `status` |
| `finance_bank_lines` | Ekstre satırı | `statement_id`, `date`, `value_date`, `amount`, `description`, `counterparty_iban`, `counterparty_name`, `reference`, `match_status` (`unmatched`, `suggested`, `matched`, `ignored`), `matched_doc` |
| `finance_bank_rules` | Eşleştirme kuralı | `pattern`, `field`, `partner_id`, `account_role`, `priority` |
| **`finance_payments`** | Tahsilat / ödeme | `number`, `direction` (`in`, `out`), `partner_id`, `date`, `method` (`cash`, `bank`, `credit_card`, `cheque`, `note`, `offset`), `cashbox_id`, `bank_account_id`, `amount`, `currency_code`, `rate`, `is_advance`, `status`, `source` |
| `finance_payment_allocations` | Fatura kapatma | `payment_id`, `invoice_id`, `installment_id`, `amount` |
| **`finance_instruments`** | Çek / senet | `kind` (`cheque`, `note`), `direction` (`received`, `issued`), `serial_no`, `drawer_name`, `drawer_tax_no`, `bank_id`, `branch`, `account_no`, `due_date`, `issue_place`, `amount`, `currency_code`, `partner_id`, `state` (`draft`, `portfolio`, `bank_collection`, `bank_guarantee`, `endorsed`, `issued`, `paid`, `bounced`, `returned`, `cancelled`), `rate`, `amount_local`, `endorsed_to_partner_id`, `bank_account_id` |
| `finance_instrument_moves` | Çek/senet hareketi | `instrument_id`, `date`, `from_state`, `to_state`, `slip_id`, `partner_id`, `bank_account_id`, `note`, `cancelled_at` |
| `finance_instrument_slips` | Bordro | `number`, `direction`, `kind`, `type` (`receive`, `issue`, `endorse`, `to_collection`, `to_guarantee`, `collected`, `bounced`, `return`, `to_portfolio`), `date`, `partner_id`, `cashbox_id`, `bank_account_id`, `currency_code`, `status` |
| `finance_instrument_slip_lines` | Bordro satırı | `slip_id`, `instrument_id` |
| `finance_fx_differences` | Kur farkı | `number`, `date`, `partner_id`, `partner_role`, `currency_code`, `amount` (TL, kâr artı), `invoice_id` (kur farkı faturası), `status` |
| `finance_fx_revaluations`, `finance_fx_revaluation_lines` | Kur değerlemesi | `number`, `date`, `currency_code`, `rate`, `status`; satırda cari, kasa ya da banka, döviz bakiyesi, defter değeri, fark |
| `finance_payment_runs`, `finance_payment_run_lines` | Ödeme önerisi | `number`, `date`, `bank_account_id`, `due_until`, `status`; satırda belge, taksit, tutar, seçili mi, ödeme |
| `finance_balance_letters` | Mutabakat mektubu | `number`, `partner_id`, `date`, bakiye, yanıt durumu ve notu |
| `finance_collection_notes` | Tahsilat görüşmesi | `partner_id`, `date`, `channel`, `result` (`promised`, `follow_up`, `unreachable`, `disputed`, `reminded`), `promise_date`, `promise_amount` (TL), `follow_up_on`, `contact_name`, `note`, `overdue` |
| `finance_planned_payments` | Düzenli ödeme | `name`, `kind` (`entry`, `partner`, `loan`), `purpose`, `partner_id`, `loan_account_id`, `amount` (TL), `frequency` (`once`, `monthly`, `quarterly`, `yearly`), `next_date`, `anchor_day`, `end_date`, kasa ya da banka, `is_active` |

Para alanları Money (INTEGER küçük birim) olarak tutulur. Dövizli kayıtta hem işlem para birimi tutarı hem yerel tutar saklanır; kur belge tarihinde sabitlenir.

## Durum makinesi

Fatura:

| Durum | Geçiş |
|---|---|
| `draft` | Düzenlenebilir. `PostInvoice` → (onay kuralı varsa `pending_approval`) `posted` · silinebilir |
| `pending_approval` | onay → `posted` · ret → `draft` |
| `posted` | Numara kesinleşir, cari harekete yazılır. Düzenlenemez. Ödeme durumu `residual` ile izlenir: `unpaid`, `partial`, `paid` (türetilmiş). `CancelInvoice` → `cancelled` (kural 6) · iade faturası ile kısmen veya tamamen ters kayıt |
| `cancelled` | Cari hareket ters kayıtla kapatılır; numara boşa düşmez, belge iptal olarak kalır |

Tahsilat/ödeme: `draft` → `posted` → (`cancelled`, ters kayıt). Kasa fişi aynı. Banka ekstresi: `imported` → `reconciling` → `done`.

Çek/senet (alınan): `portfolio` → `endorsed` (ciro) · `bank_collection` → `paid` veya `bounced` · `bank_guarantee` → `portfolio` (iade) veya `paid` · `bounced` → `returned` (müşteriye iade) veya `portfolio` (yeniden). Verilen: `issued` → `paid` · `bounced`. Her geçiş bir bordroyla yapılır ve cari/banka hareketi üretir. Portföyden doğrudan tahsil, bankadan ya da cirodan portföye geri alma ve verilen evrakın iadesi de bordroyladır (ADR-0021).

## İş kuralları

1. Fatura numarası `PostInvoice` anında `core_sequences`'tan, şirket ve fatura türü serisine göre alınır; taslakta numara yoktur. e-Belge kullanan şirkette numara biçimini `edocument` sağlar (genişleme noktası `finance.invoice-numbering`): 3 harf seri + 4 hane yıl + 9 hane sıra.
2. Vergi ve tevkifat satır bazında hesaplanır ve satırda kuruşa yuvarlanır (Bölüm 3, "Yuvarlama"). Vergi dökümü ve belge toplamı satırların toplamıdır, yeniden yuvarlanmaz; böylece sipariş ile faturası kuruşu kuruşuna aynıdır. Belge toplamı ile vergi dökümü arasındaki fark 0 olmak zorundadır.
3. Tevkifat: satırda tevkifat kodu varsa `withheld_amount = KDV × oran` (ör. 9/10, 7/10, 5/10, 2/10). Kısmi tevkifat, KDV dahil tutar tebliğdeki alt sınırı aşıyorsa uygulanır (Bölüm 3, "KDV tevkifatı"). Satıcı olarak düzenlenen tevkifatlı faturada alıcı tutarı ödemez; tahsil edilecek tutar `total − withholding_total` olur. Alıcı olarak kaydedilen tevkifatlı faturada tevkif edilen KDV, beyan için ayrıca raporlanır (2 No.lu KDV).
4. İrsaliyeli fatura veya irsaliyeye bağlı fatura: `dispatch_refs` doldurulur. Sevk tarihinden itibaren 7 gün içinde fatura düzenlenmesi gerekir (VUK 231/5); süresi geçen sevkler çalışma alanında uyarı olarak çıkar ve **Faturalanmamış sevkler** listesinde görünür. Süre ayardır (varsayılan 7 gün, 0 kapatır). Sevk bilgisini kaynak modül (sales) `finance.uninvoiced-dispatches` genişleme noktasıyla verir; taslak fatura düzenlenmiş sayılmaz.
5. Kesinleşmiş fatura değiştirilemez. Düzeltme iade faturası veya iptal ile yapılır. e-Belge gönderilmiş faturanın iptali `edocument`'in onayına bağlıdır (genişleme noktası `finance.can-cancel-invoice` bir "hayır" ve gerekçe dönebilir).
6. `CancelInvoice` yalnızca kapatılmamış (`residual = total`) faturada yapılabilir; önce kapatmalar geri alınır.
7. Cari hareket defteri yalnızca ekleme ile değişir; silme yoktur. İptal ters kayıt olarak yazılır.
8. Kapatma: tahsilat bir veya birden fazla faturaya dağıtılır; dağıtılmayan kısım avans olarak kalır. Otomatik kapatma vadesi en eski açık kalemden başlar (FIFO); ancak fatura kesinleşmeden önce aynı kaynak belgeye (ör. kasa vardiyası) ödeme alınmışsa önce o ödeme kapatılır. Döviz kapatmada kapatma kuruyla belge kuru arasındaki fark `fx_diff` olarak yazılır ve kur farkı raporundan tek tıkla kur farkı faturası taslağı açılır (ADR-0045).
9. Dönem sonu kur değerlemesi açık dövizli cari, banka ve kasa bakiyelerini değerleme kuruyla yerel paraya çevirir; fark `finance.fx-revaluation-posted.v1` olarak yayımlanır. Cari farkı bir sonraki gün ters çevrilir; kasa ve banka farkı kalıcıdır (ADR-0045).
10. Çek/senet: aynı seri numarası ve banka için mükerrer kayıt engellenir. Vadesi geçmiş ve portföyde duran çekler çalışma alanında çıkar. Karşılıksız çek müşterinin cari hesabına geri borç kaydı yazar ve risk kuralını tetikler.
11. Risk kullanımı = cari açık bakiye + (ayar açıksa) portföydeki ve ciro edilmiş, vadesi gelmemiş müşteri çekleri. Sales açık siparişleri bu tutara kendi tarafında ekler. Risk kuralı "uyar" veya "engelle" olabilir; "engelle" seçiliyse kullanılan tutar limiti aştığında `contacts.SetPartnerRiskStatus(blocked)` çağrılabilir (ayar).
12. Banka ekstresi eşleştirmesi sırası: referansla birebir (ödeme no, fatura no), tutar + karşı IBAN, kural tablosu, tutar + tarih yakınlığı. Önerilen eşleşme kullanıcı onayı olmadan kesinleşmez.
13. Kasa bakiyesi eksiye düşemez (ayar ile kapatılabilir). Gün sonu raporu kasa sorumlusuna aittir: sayılan tutar kasa bakiyesiyle karşılaştırılır, fark varsa açıklama zorunludur. Sayım kasayı kilitlemez ve farkı kendiliğinden kaydetmez; sonradan güne hareket eklenirse sayım "değişti" olarak işaretlenir ve gün yeniden sayılabilir.
14. Kapalı muhasebe dönemine tarihli fatura, tahsilat veya ödeme kesinleştirilemez: `accounting` kuruluysa genişleme noktası `finance.can-post-on-date` dönem kontrolünü yapar. İptalde hem belgenin tarihi hem ters kaydın yazılacağı tarih denetlenir. Finance bu kuralı muhasebeyi bilmeden uygular.
15. Fatura oluşturma komutları (`CreateInvoiceDraft`, `CreateVendorBillDraft`) her zaman taslak üretir; kesinleştirme kullanıcı işlemidir. Aynı kaynak satır için faturalanabilir miktarın aşılmasını kaynak modül denetler; finance gelen komutun `idempotency_key` değerini kontrol ederek çift taslağı engeller.

16. Serbest meslek makbuzu ve gider pusulası alış tarafının belgeleridir; alış izinlerini kullanır, ödeme önerisine ve KDV indirimine girer. Stopaj satırda ayrı seçilir, ödenecek tutardan düşer ve 360'a yazılır. Makbuzda karşı tarafın makbuz numarası zorunludur; gider pusulasında numara aranmaz ve KDV hesaplanmaz. İkisinden de iade faturası açılmaz, belge iptal edilir.
17. Ödeme önerisi vadesi gelen alış belgelerini cari bazında toplar, seçilenleri cari başına tek ödemeyle yazar ve talimat dosyasını (pain.001 ya da CSV) verir. Dosya bankaya kendiliğinden gönderilmez.
18. Nakit akış açık belgeleri, çek ve senetleri vade haftasına ya da ayına dağıtır; kasa ve banka bakiyesinden başlar. Dağıtılmamış avans ve teminattaki evrak dahil değildir.
19. Kasa ve banka fişinde, banka kuralında ve ekstre satırında paranın karşılığı seçilir (vergi, SGK, avans, banka masrafı, sermaye, kasa farkı); muhasebe karşı hesabı bundan bulur (ADR-0071).
20. Alış faturasının ürünsüz satırında masraf türü seçilir: hizmet, gider ya da mal maliyetine dağıtılacak. Sonuncusu yalnızca alış belgesinde olur.
21. Tahsilat takibi: vadesi geçmiş alacağı, faturaya bağlanmamış parasından büyük olan müşteri takiptedir. Durum son görüşmeden ve görüşmeden sonra kaydedilen paradan bulunur. Söz günü geçip söz verilen tutar gelmediyse söz tutulmamıştır. Gün yazılmayan görüşmede müşteri ayardaki süre kadar sonra yeniden aranır (ADR-0081).
22. Ödemesi durdurulan alış faturası borç olarak kalır; öneriye girmez, otomatik kapanmaz, ödeme dağıtılamaz, nakit akışta çıkış sayılmaz. Neden zorunludur.
23. Düzenli ödeme günü gelince ödeneceklerde ve nakit akışta görünür. Ödenince fiş yazılır ve plan sonraki güne geçer; ay kısaysa gün ayın sonuna kayar, sonraki ayda asıl gününe döner. Faturası gelecek ödemede, carinin o ay alış faturası varsa dönem atlanır. Kredi taksitinde anapara kredi hesabına virman, faiz çıkış fişidir.

## Ekranlar ve menü

Modül seçicide **Finans** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Finans çalışma alanı (eldeki para, ilgilenilmesi gerekenler, sözü verilen tahsilatlar, iki hafta içinde ödenecekler) | Çalışma alanı |
| Faturalar | Satış faturaları, Alış faturaları, İade faturaları, Proformalar | Liste, Kayıt (satır tablosu, vergi dökümü, bağlam paneli: cari bakiye, risk, kaynak belge, e-belge durumu genişleme noktası) |
| Cari | Cari hesaplar (bakiye listesi), Cari (sırada ne var, tahsilat görüşmeleri, hatırlatma, açık kalemler, ekstre), Yaşlandırma, Mutabakat | Liste, Rapor |
| Tahsilat ve ödeme | Tahsilat takibi, Ödenecekler, Tahsilatlar, Ödemeler, Ödeme önerisi, Düzenli ödemeler, Ödeme talepleri | Liste, Kayıt |
| Kasa ve banka | Kasalar, Kasa fişleri, Banka hesapları, Banka ekstreleri ve eşleştirme, Virman | Liste, Kayıt, eşleştirme ekranı (sol ekstre satırları, sağ öneriler) |
| Çek ve senet | Portföy, Bordrolar, Verilen çekler | Liste, Kayıt |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Fatura türleri ve seriler, Ödeme yöntemleri, Banka tanımları, Eşleştirme kuralları, Kur farkı ayarları, Risk ayarları | Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `CreateInvoiceDraft(partner, lines, source, currency, date?, dispatchRefs?, idempotencyKey)` | sales, project, pos, fleet; satış yönlü taslak fatura |
| Komut | `CreateVendorBillDraft(partner, lines, source, supplierInvoiceNo?, idempotencyKey)` | purchase, edocument (gelen e-fatura), fleet, assets |
| Komut | `CreatePaymentRequest(partner, amount, dueDate, source)` | payroll (net ücret ödemesi), hr (masraf) |
| Komut | `RegisterPayment(direction, partner, amount, method, allocations?)` | pos (vardiya kapanışı) |
| Sorgu | `GetPartnerBalance(partnerId, date?)` | bakiye, vadesi geçen, para birimi bazında |
| Sorgu | `GetPartnerExposure(partnerId)` | açık bakiye + risk sayılan çekler; sales risk kontrolü |
| Sorgu | `GetInvoice(id)`, `ListInvoicesBySource(source)` | kaynak belgenin fatura durumunu görmek için |
| Sorgu | `GetOpenItems(partnerId)` | portal ve mutabakat |
| Komut | `ImportBankStatement`, `MatchBankLine`… | Banka ekstresi (`contracts/bank.ts`) |
| Komut, sorgu | Kur farkı, değerleme, ödeme önerisi, mutabakat mektubu | `contracts/fx.ts`, `contracts/payment-runs.ts`, `contracts/balance-letters.ts` |
| Sorgu | `GetVatReport(from?, to?)`, `GetPartnerTurnover(side, from?, to?, threshold?)`, `GetCashReport(from?, to?, cashboxId?)`, `ListUninvoicedDispatches()` | raporlar |
| Komut, sorgu | Tahsilat takibi, cari özeti, hatırlatma; ödenecekler, ödemeyi durdurma, düzenli ödemeler | `contracts/collections.ts`, `contracts/payables.ts` |
| Komut | `CloseCashDay(cashboxId, date, counted, note?)` | gün sonu sayımı |
| Olay | `finance.invoice-posted.v1` | fatura, yön, tür, cari, satırlar (kaynak satır, miktar, tutar, vergi), vergi dökümü, toplamlar, kur |
| Olay | `finance.invoice-cancelled.v1` | fatura, kaynak |
| Olay | `finance.invoice-draft-deleted.v1` | silinen taslak ve kaynağı; project zaman kayıtlarını yeniden faturalanabilir yapar |
| Olay | `finance.payment-posted.v1` | ödeme/tahsilat, yöntem, kasa/banka, kapatılan faturalar |
| Olay | `finance.payment-cancelled.v1` | |
| Olay | `finance.cash-entry-posted.v1`, `finance.bank-transfer-posted.v1` | kasa ve banka hareketleri; çıkış fişi ödeme talebinden doğduysa `requestedBy` isteyen modülü verir |
| Olay | `finance.instrument-slip-posted.v1`, `finance.instrument-slip-cancelled.v1` | bordro; her çek/senedin eski/yeni durumu, tutarı ve carisi |
| Olay | `finance.fx-difference-posted.v1`, `finance.fx-revaluation-posted.v1` | kur farkı |
| Olay | `finance.invoice-overdue.v1` | günlük iş: vadesi geçen faturalar (bildirim ve portal için) |
| Genişleme noktası | `finance.invoice-numbering`, `finance.can-cancel-invoice`, `finance.can-post-on-date`, `finance.can-post-invoice` (kaynak satırın faturalanabilir miktarı), `finance.uninvoiced-dispatches` (faturası kesinleşmemiş sevkler), `finance.invoice-panel` | edocument, accounting, purchase, sales panelleri |

Olay adlarının tamamı `*-posted` / `*-cancelled` kalıbına uyar; `accounting` bu kalıbı dinler.

## İzinler

`finance.invoice.read|create|update|delete|post|cancel|export`, `finance.vendor-bill.read|create|post|cancel|hold`, `finance.payment.read|create|post|cancel`, `finance.cash.read|manage`, `finance.bank.read|manage|reconcile`, `finance.instrument.read|manage`, `finance.ledger.read`, `finance.collection.manage`, `finance.planned-payment.manage`, `finance.fx.manage`, `finance.balance-letter.manage`, `finance.report.read`, `finance.settings.manage`. Kayıt kuralları: kasa bazında ("yalnızca sorumlu olduğu kasa"), banka hesabı bazında, satış temsilcisinin kendi carileri (contacts kuralını kullanır).

## Ayarlar

Fatura türü ve seri eşlemesi, varsayılan vade, kesinleştirmede onay kuralı (tutar eşiği), risk kuralı (uyar/engelle, çekler dahil mi, otomatik bloke), otomatik kapatma (açık/kapalı), kur farkı politikası (otomatik taslak/rapor), dönem sonu değerleme ve ters çevirme, kasa eksi bakiye izni, banka eşleştirme toleransı (gün ve tutar), sevkten sonra fatura süresi (7 gün kuralı uyarısı), yeniden arama süresi ve tahsilat sorumlusu, düzenli ödeme hatırlatma günü.

## Raporlar

Cari ekstre (para birimi bazında, açılış/kapanış), alacak ve borç yaşlandırması (0–30, 31–60, 61–90, 90+), vade analizi ve tahsilat tahmini, kasa raporu ve gün sonu, banka bakiye özeti, çek/senet portföy ve vade raporu, KDV dökümü (hesaplanan, indirilecek, tevkifat), satış ve alış fatura listesi, kur farkı raporu, nakit akış (vadeye göre giriş/çıkış), Ba/Bs mutabakatı için cari bazında KDV hariç 5.000 TL ve üzeri (eşik parametre) fatura toplamları.

KDV dökümü fatura tarihine göredir. Hesaplanan: satış ve alış iadesi; indirilecek: alış ve satış iadesi. Tevkifatlı alışta KDV'nin tamamı indirilir, tevkif edilen kısım sorumlu sıfatıyla (2 No.lu) ayrıca gösterilir; satışta ve iadelerde yalnızca tevkif edilmeyen kısım sayılır. Devreden KDV dökümde yoktur.

## Bildirimler

Fatura onaya düştü → onaylayıcı; vadesi geçen alacak (günlük özet) → satış temsilcisi ve finans; çek vadesi yaklaşıyor (3 gün) → finans; karşılıksız çek → finans ve satış temsilcisi; banka ekstresinde eşleşmeyen satır (günlük özet) → finans; risk limiti aşıldı → satış temsilcisi; tutulmayan ödeme sözü ve arama günü gelen müşteri → tahsilat sorumlusu; yaklaşan düzenli ödeme → planı yazan.

## Türkiye'ye özgü

- KDV oranları %1, %10, %20 (8 ve 18 geçmiş tarihli belgeler için tanımlı kalır); oranlar `base` vergi tanımında, tarih aralığıyla.
- Tevkifat kodları ve oranları (GİB listesi: yapım işleri, etüt-proje, temizlik, yemek, işgücü, güvenlik, taşımacılık vb.), tam tevkifat ve belirlenmiş alıcılar.
- İstisna kodları (ör. 301 ihracat, 351 istisna olmayan diğer) e-Fatura vergi muafiyet kodu olarak satırda tutulur.
- Serbest meslek makbuzu (stopaj, KDV tevkifatı) ve gider pusulası (stopaj) türleri. Hazır stopaj oranları: serbest meslek %20, telif %17; esnafa ödemede hurda ve imalat %2, diğer mal %5, hizmet %10 (2009/14592 sayılı karar). Oranlar `base` vergi tanımıdır, değiştirilebilir.
- Fatura düzenleme süresi (7 gün), fatura üzerinde irsaliye bilgisi, VKN/TCKN zorunluluğu (e-Arşiv'de nihai tüketici için TCKN veya 11111111111).
- Çek Kanunu'na uygun çek bilgileri (keşide yeri, seri no, karekod alanı isteğe bağlı) ve senet (bono) takibi.
- Ba/Bs bildirim yükümlülüğü Eylül 2024 döneminden itibaren kaldırıldı (VUK Genel Tebliği 565); liste cari mutabakatı içindir: belge sayısı ve KDV hariç tutar.

## Özel alanlar

Fatura, fatura satırı, tahsilat/ödeme, çek/senet, banka hesabı.

## Kabul kriterleri

1. 3 satırlı, iki farklı KDV oranlı faturada KDV satırda yuvarlanır, vergi dökümü oran bazında satırların toplamıdır ve belge toplamı ile döküm arasında 0,00 fark vardır.
2. 10.000 TL + %20 KDV, 9/10 tevkifat kodu elle seçilmiş satış faturası (2026 sınırı 12.000 TL aşılmaz, taslak uyarır): KDV 2.000, tevkif edilen 1.800, tahsil edilecek 10.200.
3. Kesinleşmiş fatura düzenleme ekranında salt okunurdur; düzenleme isteği 409 döner.
4. 3 açık faturalı cariye gelen tahsilat FIFO ile en eski faturadan başlayarak kapatır; artan tutar avans kalır.
5. 1.000 EUR fatura kur 35,00, tahsilat kur 36,00: kapatmada 1.000 TL kur farkı hesaplanır ve kur farkı faturası taslağı önerilir.
6. Aynı `idempotencyKey` ile ikinci `CreateInvoiceDraft` komutu yeni taslak açmaz, ilk taslağı döner.
7. Müşteri çeki portföy → tahsile verme → karşılıksız akışında her adım bordroyla yapılır; karşılıksız adımında müşterinin cari bakiyesi çek tutarı kadar artar.
8. Kapalı döneme (accounting kurulu) tarihli fatura kesinleştirilemez; accounting kurulu değilse kesinleşir.
9. Banka ekstresi içe aktarıldığında referansı fatura numarası olan satır otomatik "önerilen" olur; kullanıcı onayı olmadan cari harekete yazılmaz.
10. Müşteri 1.000 TL gecikmiş borcu için söz verir: aranacaklardan çıkar, nakit akışta söz gününe geçer. Gün geçer ve para gelmezse "söz tutulmadı" olarak listenin başına döner.
11. Ödemesi durdurulan fatura ödeme önerisinde çıkmaz ve ödeme dağıtımı reddedilir; yeniden açılınca ödenir.
12. 1.000 TL kredi taksitinin 300 TL'si faizse kredi hesabına 700 TL, kredi faizine 300 TL yazılır ve plan sonraki aya geçer.

## Sürüm aşamaları

- **MVP:** Satış ve alış faturası (KDV, tevkifat, istisna), iade faturası, cari hareket ve ekstre, tahsilat ve ödeme, kapatma, kasa, banka hesabı ve manuel banka hareketi, yaşlandırma, risk kullanımı sorgusu.
- **v1.1:** Çek ve senet, banka ekstresi içe aktarma ve eşleştirme, döviz kapatma ve kur farkı, ödeme önerisi, serbest meslek ve gider pusulası, mutabakat.
- **Sonra:** Doğrudan banka entegrasyonu (açık bankacılık), sanal POS mutabakatı, nakit akış planlama, krediler ve taksit planı.
