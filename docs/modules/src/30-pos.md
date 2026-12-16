# pos · Perakende satış

## Amaç ve kapsam

Mağaza kasasında hızlı satış yapar. Kapsam:

- Kasa ekranı: barkodla veya dokunmatik ürün seçimi, miktar, iskonto (yetkiye bağlı), müşteri seçimi (opsiyonel), askıya alma, iade.
- Ödeme: nakit, kredi kartı (POS cihazı), karma ödeme, hediye çeki; para üstü.
- Fiş: Yeni Nesil ÖKC (yazar kasa POS) entegrasyonu ile mali fiş; ÖKC olmayan satışta e-Arşiv fatura (edocument).
- Vardiya: açılış (kasa devir tutarı), kapanış (sayılan nakit, fark), Z raporu verisi.
- Çevrim dışı çalışma: bağlantı kesilince satış yerel kuyrukta tutulur, bağlantı gelince gönderilir.
- Mağaza ve kasa tanımı, kasiyer yetkileri, mağaza fiyat listesi.

## Kapsam dışı

- Mağaza stok transferi ve sayımı: `stock`.
- Sadakat programı ve kampanya motoru: sonraki sürüm (sales fiyat kuralları sınırlı ölçüde kullanılır).
- Restoran (masa, mutfak ekranı): kapsam dışı.

## Bağımlılıklar

Zorunlu: `base`, `product`, `stock`, `finance`. Opsiyonel: `edocument`. Komut verdiği: `stock` (`CreateDeliveryOrder`, anında tamamlanan), `finance` (`RegisterPayment`, `CreateInvoiceDraft` toplu, `edocument_policy = skip`), `edocument` (`IssueRetailEArchive`). Dinlediği olay yoktur.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| `pos_stores` | Mağaza | `code`, `name`, `warehouse_ref`, `pricelist_ref`, `address` |
| `pos_registers` | Kasa | `store_id`, `code`, `ecr_device_id`, `ecr_model`, `cashbox_ref`, `status` |
| **`pos_shifts`** | Vardiya | `register_id`, `cashier_user_id`, `opened_at`, `opening_cash`, `closed_at`, `counted_cash`, `expected_cash`, `difference`, `status`, `z_report_no` |
| **`pos_receipts`** | Satış fişi | `shift_id`, `number`, `ecr_receipt_no`, `earchive_ref`, `partner_id`, `datetime`, `subtotal`, `discount_total`, `tax_total`, `total`, `status` (`paid`, `returned`, `voided`), `offline_uuid` |
| `pos_receipt_lines` | Satır | `receipt_id`, `variant_id`, `barcode`, `qty`, `unit_price`, `discount`, `tax_id`, `net` |
| `pos_payments` | Ödeme | `receipt_id`, `method`, `amount`, `card_last4`, `auth_code` |

## Durum makinesi

Vardiya: `open` → `closing` (sayım) → `closed` (finance ve stock kayıtları gönderildi). Fiş: `draft` → `paid` → (`returned`, kısmi iade ayrı fişle) · `voided` (aynı vardiyada, ÖKC iptal fişiyle).

## İş kuralları

1. Kasa ekranı yalnızca açık vardiyada satış yapar; bir kasada aynı anda tek açık vardiya olur.
2. Fiyat mağaza fiyat listesinden, KDV dahil gösterilir; satır iskontosu kasiyer yetki sınırını aşamaz (yönetici onayı PIN ile).
3. Stok düşümü her fişte anında (ayar) veya vardiya kapanışında toplu yapılır; negatif stoğa satış ayarla izinlidir.
4. ÖKC entegrasyonunda fiş numarası ve mali bilgiler cihazdan döner; cihaz hatasında satış tamamlanmaz.
5. ÖKC yoksa veya müşteri fatura isterse (VKN/TCKN ile) `IssueRetailEArchive` ile e-Arşiv düzenlenir; bu fiş toplu faturada tekrar e-belgeye çevrilmez.
6. Vardiya kapanışında beklenen nakit = açılış + nakit satış − nakit iade − kasadan çıkış; fark yetki sınırını aşarsa yönetici onayı gerekir.
7. Kapanışta ödeme yöntemleri bazında `finance.RegisterPayment` (kasa ve POS banka hesabına) ve günlük satışlar için `edocument_policy = skip` işaretli toplu fatura taslağı gönderilir.
8. Çevrim dışı fişler `offline_uuid` ile idempotent gönderilir; aynı fiş iki kez kaydedilmez.
9. İade, orijinal fiş numarasıyla yapılır; fişsiz iade yetki ister.

## Ekranlar ve menü

Modül seçicide **Perakende satış** adıyla görünür. Kasa ekranı tam ekran, dokunmatik ve klavye kısayollu ayrı bir düzendir (kabuk gizlenir).

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Perakende çalışma alanı (bugünkü satış, açık vardiyalar, kasa farkları, en çok satanlar) | Çalışma alanı |
| Kasa | Kasa ekranı | Özel ekran |
| İşlemler | Vardiyalar, Fişler, İadeler | Liste, Kayıt |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Mağazalar, Kasalar ve ÖKC, Kasiyer yetkileri | Liste, Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Olay | `pos.shift-closed.v1` | vardiya, toplamlar, fark |
| Olay | `pos.receipt-paid.v1` | portal ve raporlama için |
| Adaptör arayüzü | `EcrProvider` | `sale`, `void`, `zReport`, `status` |

## İzinler

`pos.sell`, `pos.discount` (sınırlı/sınırsız), `pos.return`, `pos.void`, `pos.shift.open|close|approve_difference`, `pos.report`, `pos.settings.manage`. Kayıt kuralı: mağaza bazında.

## Ayarlar

Stok düşüm zamanı, negatif stok izni, kasiyer iskonto sınırı, kasa farkı onay eşiği, fişsiz iade izni, çevrim dışı süre sınırı.

## Raporlar

Mağaza ve kasa satış özeti, saatlik satış, ödeme yöntemi dağılımı, kasiyer performansı, kasa farkları, iade raporu, en çok satan ürünler.

## Bildirimler

Kasa farkı eşik üstü → mağaza müdürü; ÖKC bağlantı hatası → mağaza müdürü ve BT; çevrim dışı kuyruk 1 saati aştı → BT.

## Türkiye'ye özgü

Yeni Nesil ÖKC (GMP-3 protokolü) entegrasyonu, Z raporu, e-Arşiv ile perakende fatura, fatura düzenleme sınırı (tutar eşiği parametre).

## Özel alanlar

Fiş.

## Kabul kriterleri

1. Vardiya açık değilken satış yapılamaz.
2. Çevrim dışı kesilen 5 fiş bağlantı gelince bir kez kaydedilir; tekrar gönderimde çift kayıt oluşmaz.
3. Vardiya kapanışında nakit farkı doğru hesaplanır ve eşik üstünde onay ister.
4. e-Arşiv düzenlenen satış, vardiya toplu faturasında ikinci kez e-belgeye çevrilmez.

## Sürüm aşamaları

- **MVP (Sonraya katmanında):** Kasa ekranı, nakit ve kart ödeme, vardiya, stok düşümü, finance aktarımı.
- **v1.1:** ÖKC entegrasyonu, e-Arşiv, çevrim dışı çalışma, iade.
- **Sonra:** Sadakat, kampanya motoru, çoklu mağaza merkezi yönetim.
