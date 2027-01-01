# sales · Satış

## Amaç ve kapsam

Müşteriye teklif vermekten siparişin sevk ve faturasına kadar satış sürecini yönetir. Kapsam:

- Satış teklifi: sürümleme, geçerlilik tarihi, PDF/e-posta ile gönderim, kabul/ret.
- Satış siparişi: fiyat, iskonto, vergi, teslim tarihi, kısmi sevk ve fatura takibi.
- Fiyatlandırma: müşteriye fiyat listesi ataması, iskonto anlaşmaları (müşteri/grup × ürün/kategori), kampanya iskontosu, satır ve belge iskontosu, iskonto üst sınırı ve onayı.
- Kredi limiti ve risk kontrolü (sipariş onayında).
- Sevk talebi (stoka komut), faturalama talebi (finansa komut).
- Satış iadesi: iade siparişi, iade girişi, iade faturası talebi.
- Proforma fatura (mali belge değildir).
- İşin takibi: onaya gönderme, müşteriye söz verilen teslim günü, teklif takibi, faturalanacak siparişler.
- Satış hedefleri ve temsilci performansı (v1.1).

## Kapsam dışı

- Fatura, tahsilat, cari bakiye: `finance`.
- Sevkiyatın fiziksel işlenmesi: `stock`.
- Aday ve fırsat: `crm`.
- Perakende kasa satışı: `pos`.

## Bağımlılıklar

Zorunlu: `base`, `contacts`, `product`. Opsiyonel: `stock` (sevk, rezervasyon, uygunluk), `finance` (faturalama, risk kullanımı). Komut verdiği: `stock` (`CreateDeliveryOrder`, `ReserveStock`, `CancelTransferBySource`, `CreateReceiptOrder` iade için), `finance` (`CreateInvoiceDraft`; sorgu `GetPartnerExposure`). Dinlediği olaylar: `stock.delivery-done.v1` (sevk edilen miktarı yazar), `stock.return-received.v1`, `finance.invoice-posted.v1` (faturalanan miktarı yazar), `finance.invoice-cancelled.v1`.

`stock` kurulu değilse ürünler hizmet gibi davranır: sipariş onaylanınca "sevk edildi" kabul edilir (ayar ile). `finance` kurulu değilse faturalama düğmesi gizlenir ve sipariş "sevk edildi" ile tamamlanır.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`sales_quotations`** | Teklif | `number`, `revision`, `customer_id`, `contact_person_id`, `invoice_address_id`, `delivery_address_id`, `quotation_date`, `valid_until`, `currency_code`, `rate`, `pricelist_id`, `payment_term_id`, `incoterm`, `sales_rep_user_id`, `team_id`, `opportunity_ref` (crm'den gelirse), `subtotal`, `discount_total`, `tax_total`, `total`, `total_local`, `notes_customer`, `notes_internal`, `terms_text`, `lost_reason_id` |
| `sales_quotation_lines` | Teklif satırı | `quotation_id`, `sequence`, `type` (`product`, `section`, `note`), `variant_id`, `description`, `qty`, `uom_id`, `unit_price`, `discount1`, `discount2`, `discount3` (zincir iskonto), `tax_ids`, `withholding_code`, `line_subtotal`, `line_tax`, `line_total`, `delivery_lead_days`, `is_optional` |
| **`sales_orders`** | Sipariş | teklif alanlarına ek: `quotation_id`, `customer_po_no`, `customer_po_date`, `requested_date`, `committed_date`, `warehouse_id`, `invoice_policy` (`ordered`, `delivered`), `delivery_status` (`none`, `partial`, `full`), `invoice_status` (`none`, `to_invoice`, `partial`, `full`), `credit_check_result`, `hold_reason` |
| `sales_order_lines` | Sipariş satırı | teklif satırı alanlarına ek: `qty_ordered`, `qty_delivered`, `qty_invoiced`, `qty_returned`, `requested_date`, `warehouse_id`, `route` (`stock`, `dropship`, `manufacture`), `cost_snapshot` |
| **`sales_returns`** | İade | `number`, `order_id`, `customer_id`, `reason_id`, `return_date`, `refund_method` (`credit_note`, `replacement`), `status` |
| `sales_return_lines` | İade satırı | `return_id`, `order_line_id`, `variant_id`, `qty`, `condition` (`resellable`, `damaged`), `lot_id` |
| `sales_customer_terms` | Müşteriye özel ticari ayar | `customer_id`, `pricelist_id`, `discount_agreement_ids`, `max_discount`, `delivery_method`, `invoice_policy` |
| **`sales_discount_agreements`** | İskonto anlaşması | `name`, `applies_customer` (`customer`, `group`, `all`), `customer_target_id`, `applies_product` (`variant`, `template`, `category`, `all`), `product_target_id`, `min_qty`, `min_amount`, `discount_percent`, `valid_from`, `valid_to`, `stackable` |
| `sales_teams` | Satış ekibi | `name`, `leader_user_id`, `member_user_ids`, `target_amount` |
| `sales_lost_reasons` | Kayıp nedeni | `name` |
| `sales_return_reasons` | İade nedeni | `name` |
| `sales_targets` | Hedef | `user_id`, `team_id`, `period`, `amount`, `currency_code` |
| `sales_settings` | Ayarlar | bkz. "Ayarlar" |

## Durum makinesi

Teklif:

| Durum | Geçiş |
|---|---|
| `draft` | `SendQuotation` → `sent` · `ConfirmQuotation` → sipariş oluşur, teklif `won` |
| `sent` | `ReviseQuotation` → yeni revizyon `draft`, eski `superseded` · `MarkQuotationWon` → `won` · `MarkQuotationLost(reason)` → `lost` · süre dolunca → `expired` |
| `won` | Siparişi açılmadıysa `ConfirmQuotation` ile açılır |
| `won`, `lost`, `expired`, `superseded` | Son durum; `expired` teklif kopyalanarak yenilenebilir |

Sipariş:

| Durum | Anlamı | Geçiş |
|---|---|---|
| `draft` | Taslak; onaya gönderildiyse `submitted_at` doludur | `SubmitSalesOrder` → yöneticinin listesine düşer · `SendBackSalesOrder(note)` → temsilciye döner · `ConfirmSalesOrder` → onay kuralı varsa `pending_approval`, risk aşımı varsa `on_hold`, değilse `confirmed` |
| `pending_approval` | Onayda | `base.approval-granted` → `confirmed` · `base.approval-rejected`, `base.approval-withdrawn` → `draft` · iskonto onayından sonra tutar kuralı varsa ikinci talep açılır |
| `on_hold` | Kredi/risk blokesi | `ReleaseHold` (yetkili) → `confirmed` · `CancelSalesOrder` → `cancelled` |
| `confirmed` | Onaylı; sevk ve fatura süreci açık | sevk ve fatura tamamlanınca otomatik `done` · `CancelSalesOrder` (sevk ve fatura yoksa) → `cancelled` · `CloseSalesOrder` (kalan miktarı kapat) → `done` |
| `done` | Tamamlandı | yok |
| `cancelled` | İptal | yok |

## İş kuralları

1. Fiyat bulma sırası: müşteriye özel fiyat listesi (`sales_customer_terms`) → teklif/siparişte seçilen liste → varsayılan liste (`product.ResolvePrice`). Kullanıcı fiyatı değiştirebilir; liste fiyatının altına inilmesi iskonto sayılır. Listenin para birimi belgeninkinden farklıysa fiyat belge tarihindeki kurla çevrilir; kur yoksa birim fiyat elle girilir.
2. İskonto: satırda en fazla üç zincir iskonto (%10 + %5 = %14,5). Uygulanabilir iskonto anlaşmaları otomatik önerilir; `stackable = false` olan anlaşma diğerleriyle birleşmez, en yüksek olanı seçilir.
3. Kullanıcının iskonto üst sınırı (rol veya müşteri ayarı) aşılırsa sipariş onaya düşer (onay kuralı koşulu: `max_line_discount > x`).
4. Vergiler `base.ResolveTaxes` ile bulunur: ürünün vergi grubu, müşterinin vergi profili (yurt dışı → ihracat istisnası, belirlenmiş alıcı → tutar alt sınırı aşıyorsa tevkifat), belge tarihi.
5. Kredi kontrolü sipariş onayında yapılır: açık bakiye (`finance`) + onaylı ama faturalanmamış siparişler (kısmen faturalananın yalnızca kalan kısmı) + bu sipariş > kredi limiti ise sipariş `on_hold` olur. Müşterinin risk durumu `blocked` ise onay reddedilir. `finance` kurulu değilse yalnızca açık siparişler toplamı dikkate alınır.
6. Sipariş onaylanınca `stock` kuruluysa sevk emri oluşturulur (ayar: onayda / elle). Sevk emri siparişte seçilen depodan açılır; depo seçilmemişse ana depodan. İade de aynı depoya kabul edilir. Rezervasyon ayara göre onayda yapılır.
7. Sevk edilen miktar sipariş miktarını aşamaz; tolerans ayarı varsa (%x) aşabilir ve fark etkinlik akışına yazılır.
8. Faturalanabilir miktar: `invoice_policy = delivered` ise `qty_delivered − qty_invoiced`; `ordered` ise `qty_ordered − qty_invoiced`. "Faturala" işlemi `finance.CreateInvoiceDraft` komutuyla taslak fatura açar ve kullanıcıyı faturaya götürür. İade edilip iade faturası kesilmemiş miktar faturalanmaz; faturalanmadan dönen mal için iade faturası da kesilmez.
9. Sevk veya fatura başlamış sipariş iptal edilemez; önce sevk iadesi / fatura iptali gerekir. Kapatma (`CloseSalesOrder`) kalan miktarları iptal eder, açık sevk emrini kapatır, rezervasyonu çözer. İptal gerekçe ister ve açık onay talebini kapatır; onaylanmış sipariş iptal edilse de silinmez. Sevk emri stokta iptal edilirse kalan miktar için yenisi açılır.
10. İade, yalnızca sevk edilmiş miktar kadar yapılabilir. `resellable` iade stoka girer; `damaged` iade fire/karantina lokasyonuna gider. İade faturası `finance`'ta iade faturası türüyle açılır. Stokta sevk belgesinden alınan iade, siparişe onaylı iade olarak işlenir.
11. Döviz cinsinden siparişte kur, sipariş tarihindeki kurdur; fatura kendi tarihindeki kurla kesilir.
12. Proforma fatura sipariş veya tekliften üretilir, numara serisi ayrıdır ve mali kayıt oluşturmaz.
13. Teklif onaylanırken (`ConfirmQuotation`) `is_optional` satırlar kullanıcı seçimine göre siparişe aktarılır.
14. Müşteriye söz verilen tarih (`committed_date`) istenen tarihin önüne geçer; değişince açık sevk emrinin günü de değişir. Geçmiş bir gün söz verilemez.
15. Gönderilen teklifin takip günü ayardaki süreden hesaplanır; görüşme notuyla ilerletilir ya da bitirilir.
16. Kopyalanan belge güncel fiyat ve iskontoyla açılır, satılmayan ürünü almaz; listede fiyatı olmayan ürün eski fiyatını korur.
17. Temsilci seçilmediyse ve carinin temsilcisi yoksa belge, açan kullanıcınındır.

### Uygulama notları

- **Sıradaki iş (ADR-0070):** sipariş ve teklif sayfası aşamaları ve dikkat isteyen konuları düğmesiyle gösterir. Kurallar `domain/progress.ts`'tedir.
- **Satır düzenleme:** miktar, fiyat ve iskonto tabloda değişir; Kaydet başlıkla satırları birlikte yazar. Liste fiyatındaki satırın miktarı değişince fiyat
  yeniden bulunur, elle verilen fiyat korunur. Zincir iskonto `10+5` diye yazılır.
- **Müşteri özeti ve stok:** borç `finance.balance.read` ya da `finance.ledger.read`, stok ve sevk `stock` izinleriyle görünür; izin yoksa alan boş kalır.

- **İskonto anlaşması:** satırda iskonto boş bırakılırsa uygulanır, 0 yazılırsa uygulanmaz. Birleşebilen anlaşmaların zinciri ile tek
  başına uygulanan en yüksek anlaşmadan müşteriye çok indirim veren seçilir. Uygulanan anlaşmanın kodu satırda görünür.
- **Revizyon:** yeni sürüm taslak açılır, eski sürüm "Yenilendi" olur. Taslak revizyon silinirse önceki sürüm yeniden geçerli olur.
- **Kâr marjı:** ayar açıkken yalnızca `product.cost.read` izni olana görünür. Taslakta güncel maliyet, onaylı siparişte onay
  anındaki maliyet kullanılır.
- **Ekip:** kişi tek ekipten sayılır. Lider üyelerinin belgelerini görür. Ekipler ve hedefler bu modüldedir, `crm` de bunları okur.
- **Hedef gerçekleşme:** onaylı ve tamamlanmış siparişlerin KDV hariç yerel tutarı sayılır.
- **E-posta:** belge PDF ekiyle kaydın yazışmasından gider (ADR-0041). Taslak teklif gönderilince "gönderildi" olur; sipariş
  onaylanmadan gönderilemez.

## Ekranlar ve menü

Modül seçicide **Satış ve pazarlama** adıyla görünür (kurumsal-v4 örneği).

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| Çalışma alanları | Satış yönetimi (onayımı bekleyen, teslimi geciken, faturalanacak, açık teklif, aylık ciro; ilgilenilmesi gerekenler, aranacak müşteriler, yedi gün içinde teslim edilecekler) | Çalışma alanı |
| Siparişler | Satış siparişleri, Satış teklifleri, Faturalanacaklar, İade siparişleri | Liste |
| Siparişler | Satış siparişi | Kayıt: kimlik bandı (genel toplam, kredi kullanımı, teslim, kâr marjı), bölümler "Genel", "Satırlar", "Sevkiyat ve teslimat", "Fiyat ve iskonto", "Finansal boyutlar", "Ek bilgiler"; bağlam paneli: müşteri kredi özeti, seçili satırın stoğu, etkinlik, ilgili kayıtlar |
| Ana veriler | Müşteriler (contacts'a bağlantı, satış görünümü), Fiyat listeleri (product'a bağlantı), İskonto anlaşmaları, Müşteri ticari ayarları | Liste, Kayıt |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Satış ekipleri, Kayıp ve iade nedenleri, Hedefler, Satış parametreleri, Onay kuralları (base'e bağlantı), Numara serileri | Liste |

İşlem bölmesi (sipariş kaydı): **Onay** Onayla, Reddet, Devret · **Kayıt** Düzenle, Yeni sipariş, Kopyala, Sil · **Süreç** Sevk et (bölünmüş düğme: kısmi sevk, sevk irsaliyesi yazdır), Faturala, Bloke kaldır, Kapat, İptal · **Çıktı** Onay formu, Proforma, E-posta.

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `CreateQuotation(customer, lines, source?)` | crm ve portal kullanır |
| Komut | `ConfirmSalesOrder`, `CancelSalesOrder`, `CloseSalesOrder` | |
| Sorgu | `GetSalesOrder(id)`, `ListOpenOrdersByCustomer(customerId)` | project, helpdesk, portal |
| Sorgu | `GetOpenOrderExposure(customerId)` | Onaylı ama faturalanmamış tutar (finance risk hesabı için de kullanılabilir) |
| Sorgu | `GetQuotation(id)` | crm |
| Komut | `SubmitSalesOrder`, `SendBackSalesOrder`, `SetOrderPromiseDate`, `PlanQuotationFollowUp`, `CopySalesDocument` | İşin takibi (ADR-0070) |
| Sorgu | `GetCustomerCard`, `GetLineInsights`, `GetOrderDocuments`, `ListBillableOrders`, `GetQuotationOutcomes` | Müşteri özeti, stok ve son fiyat, bağlı belgeler, faturalanacaklar, teklif sonuçları |
| Olay | `sales.quotation-sent.v1` | teklif, müşteri, tutar, fırsat referansı |
| Komut | `ReviseQuotation(id)`, `EmailQuotation`, `EmailSalesOrder` | |
| Sorgu | `GetDocumentPdf` | Teklif ve siparişin PDF'i |
| Olay | `sales.quotation-revised.v1` | eski ve yeni teklif, fırsat referansı |
| Olay | `sales.quotation-won.v1`, `sales.quotation-lost.v1` | fırsat referansı, kayıp nedeni |
| Olay | `sales.order-confirmed.v1` | sipariş, müşteri, satırlar (varyant, miktar, rota, istenen tarih), tutar (Mimari Kitapçık Şekil 8) |
| Olay | `sales.order-cancelled.v1` | sipariş |
| Olay | `sales.order-done.v1` | sipariş |
| Olay | `sales.return-confirmed.v1` | iade, satırlar |
| Genişleme noktası | `sales.order-panel` | Sipariş ekranında başka modüllerin paneli |

## İzinler

`sales.quotation.read|create|update|delete|send|confirm`, `sales.order.read|create|update|delete|confirm|cancel|close|export`, `sales.order.release-hold`, `sales.order.override-price` (liste fiyatı altına inme), `sales.return.read|create|confirm`, `sales.discount-agreement.read|create|update|delete|export`, `sales.team.*`, `sales.target.*` (aynı işlemler), `sales.quotation.write-message`, `sales.order.write-message` (e-postayla gönderme), `sales.report.read`, `sales.settings.manage`. Kayıt kuralları: "kendi kayıtları" (`sales_rep_user_id`), "ekibimin kayıtları".

## Ayarlar

Sevk emri oluşturma anı (onayda / elle), rezervasyon anı, varsayılan fatura politikası, teslim toleransı (%), teklif geçerlilik süresi (gün), gönderilen teklifin takip süresi (gün), kredi kontrolü (kapalı / uyar / blokla), stoksuz satış (izin ver / uyar / engelle), proforma serisi, zincir iskonto sayısı (1–3), kâr marjı gösterimi (yalnızca `product.cost.read` olanlara).

## Raporlar

Satış özeti (dönem, müşteri, temsilci, ürün, kategori, bölge kırılımı), açık sipariş yaşlandırma, sevk bekleyen siparişler, faturalanmamış sevkiyatlar, teklif dönüşüm oranı, kayıp nedenleri, iskonto analizi, kâr marjı (yetkili), hedef gerçekleşme, iade analizi.

## Bildirimler

Sipariş onaya düştü → onaylayıcı (base); sipariş bloke → temsilci ve finans; taslak onaya gönderildi → ekip lideri; sipariş geri verildi ya da teslim günü değişti → temsilci; teklif süresi doluyor (3 gün kala), teklif takip günü, siparişin teslim günü geçti → temsilci (her sabah 08.00, `ATLAS_SALES_REMINDERS_CRON`); sevk tamamlandı → temsilci; müşteriye teklif/sipariş onayı e-postası (şablonlu, isteğe bağlı).

## Türkiye'ye özgü

Tevkifatlı satış ve belirlenmiş alıcı kontrolü; ihracat (istisna kodu, GTİP, teslim koşulu, döviz); ihraç kayıtlı satış; KDV dahil fiyatla satış; e-Fatura senaryosu (temel/ticari) seçimi müşteriden ve sözleşmeden gelir (`edocument`).

## Özel alanlar

Teklif, teklif satırı, sipariş, sipariş satırı, iade.

## Kabul kriterleri

1. Müşteriye özel liste fiyatı, varsayılan listenin önüne geçer; kademeli fiyat miktara göre seçilir.
2. %10 + %5 zincir iskonto %14,5 olarak hesaplanır; satır, KDV ve toplam kuruşa doğru yuvarlanır.
3. Limit 400.000, açık bakiye 287.400, faturalanmamış sipariş 0 iken 120.000 TRY sipariş `on_hold` olur; yetkili bloke kaldırınca `confirmed` olur.
4. 10 adetlik siparişin 6 adedi sevk edilince `delivery_status = partial`, `qty_delivered = 6`; aynı olay iki kez gelirse miktar 6 kalır.
5. Sevk politikalı siparişte faturalanabilir miktar 6'dır; fatura postlanınca `qty_invoiced = 6`, `invoice_status = partial`.
6. Sevki başlamış sipariş iptal edilemez; hata hangi sevk belgesinin engel olduğunu söyler.
7. `stock` kurulu değilken sipariş onaylanır ve sevk adımı görünmez.
8. "Kendi kayıtları" kuralı olan temsilci başka temsilcinin siparişini göremez.
9. Temsilci siparişi onaylayamaz, onaya gönderir; yönetici geri verince temsilci düzeltip yeniden gönderir.
10. Söz verilen tarih değişince açık sevk emri aynı güne taşınır.
11. Tekliften açılan sipariş müşterinin sipariş numarasını ve istediği günü taşır; aynı tekliften ikinci sipariş açılmaz.

## Sürüm aşamaları

- **MVP:** Teklif, sipariş, fiyat bulma, zincir iskonto, vergi, kredi kontrolü, sevk ve fatura komutları, kısmi sevk/fatura takibi, iade, proforma, raporların ilk dördü.
- **v1.1:** İskonto anlaşmaları, teklif revizyonları, satış ekipleri ve hedefler, dropship rotası, müşteri e-postaları.
- **Sonra:** Abonelik siparişleri, komisyon hesabı, yapılandırılabilir ürün (CPQ).
