# contacts · Cariler

## Amaç ve kapsam

İşletmenin ilişki kurduğu bütün kişi ve kurumların tek kartıdır: müşteri, tedarikçi, hem müşteri hem tedarikçi, potansiyel müşteri, personel dışı diğer taraflar (nakliyeci, banka, kamu kurumu). Kapsam:

- Cari kartı: tüzel kişi veya gerçek kişi, vergi kimliği, roller, sınıflandırma.
- Adresler (fatura, sevk, merkez, şube), iletişim kişileri, banka hesapları (IBAN).
- Ticari koşullar: varsayılan ödeme koşulu, para birimi, teslim koşulu, satış temsilcisi. Müşteriye özel fiyat listesi ataması `sales` modülündedir, çünkü `contacts` ürün ve fiyat bilmez.
- Risk ve kredi limiti tanımı (kullanımı `finance` ve `sales` tarafından hesaplanır).
- Cari grupları ve segmentler, mükerrer kayıt tespiti ve birleştirme.
- KVKK: aydınlatma ve açık rıza kayıtları, anonimleştirme.

## Kapsam dışı

- Cari hesap bakiyesi, ekstre, mutabakat: `finance`.
- Aday ve fırsat: `crm` (aday müşteriye dönüşünce cari kartı açılır).
- Personel kartı: `hr`.

## Bağımlılıklar

Zorunlu: `base`. Opsiyonel bağımlılığı yoktur; komut vermez, olay dinlemez.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`contacts_partners`** | Cari kartı | `code`, `kind` (`company`, `person`), `name` (unvan veya ad soyad), `short_name`, `tax_number` (VKN), `national_id` (TCKN), `tax_office_id`, `foreign_tax_id`, `country_code`, `is_customer`, `is_supplier`, `is_prospect`, `group_id`, `segment_ids`, `sales_rep_user_id`, `currency_code`, `payment_term_customer_id`, `payment_term_supplier_id`, `incoterm`, `credit_limit` (Money), `credit_limit_currency`, `risk_status` (`normal`, `watch`, `blocked`), `blocked_reason`, `email`, `phone`, `website`, `mersis_no`, `notes`, `is_active` |
| `contacts_addresses` | Adres | `partner_id`, `type` (`invoice`, `delivery`, `head_office`, `branch`, `other`), `name`, `line1`, `line2`, `district_id`, `city_id`, `postal_code`, `country_code`, `is_default`, `delivery_notes`, `latitude`, `longitude` |
| `contacts_people` | İletişim kişisi | `partner_id`, `name`, `title`, `department`, `email`, `phone`, `mobile`, `is_primary`, `roles` (`purchasing`, `accounting`, `logistics`, `management`) |
| `contacts_bank_accounts` | Banka hesabı | `partner_id`, `bank_id`, `branch_name`, `iban`, `account_no`, `currency_code`, `is_default` |
| `contacts_groups` | Cari grubu | `code`, `name`, `parent_id` |
| `contacts_segments` | Segment | `name`, `color` |
| `contacts_consents` | KVKK kaydı | `partner_id`, `person_id`, `type` (`disclosure`, `marketing_email`, `marketing_sms`, `marketing_call`), `granted`, `granted_at`, `channel`, `document_file_id` |
| `contacts_merge_log` | Birleştirme kaydı | `kept_partner_id`, `merged_partner_id`, `merged_by`, `merged_at`, `snapshot` |

## Durum makinesi

Cari kartı belge değildir; `is_active` ve `risk_status` alanları vardır. Risk durumu geçişleri: `normal` ↔ `watch` ↔ `blocked`; her geçiş gerekçe ister ve etkinlik akışına yazılır.

## İş kuralları

1. `code` şirket içinde benzersizdir; boş bırakılırsa numara serisinden (`CR-{sıra:6}`) verilir.
2. Türkiye'deki tüzel kişide VKN ve vergi dairesi zorunludur; gerçek kişide TCKN zorunludur (vergi mükellefi şahıs için VKN de girilebilir). Yurt dışı caride `foreign_tax_id` kullanılır ve VKN aranmaz. Yalnızca potansiyel müşteri olan caride boş kalabilir; yazılırsa biçimi denetlenir (ADR-0084).
3. Aynı şirkette aynı VKN veya TCKN ile ikinci aktif cari açılamaz; kullanıcıya mevcut kart gösterilir. Şube carileri için ana cariye bağlı "şube" adresi kullanılır.
4. IBAN, TR için 26 karakter ve mod-97 kontrolüyle doğrulanır; diğer ülkeler için ülke uzunluk tablosu kullanılır.
5. En az bir fatura adresi olmayan cari için fatura kesilemez (kural `finance` tarafından sorgu ile kontrol edilir; kartta uyarı gösterilir).
6. Risk durumu `blocked` olan cariye yeni satış siparişi onaylanamaz (`sales` kontrol eder).
7. Birleştirme: iki cari birleştirildiğinde kaybeden kartın açık belgesi yoksa birleştirme yapılır; geçmiş belgeler kaybeden kartın kimliğini korur, rapor read model'i birleştirme kaydını izler. Açık belge varsa birleştirme reddedilir.
8. Pasif cari yeni belgede seçilemez.
9. Anonimleştirme yalnızca gerçek kişi kartında ve iletişim kişilerinde yapılır; mali belge varsa ad soyad "Anonim kişi #id" olur, VKN/TCKN yasal saklama süresi boyunca maskelenmiş saklanır.

## Ekranlar ve menü

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Cariler çalışma alanı (yeni cariler, eksik bilgili cariler, riskli cariler, mükerrer şüphesi) | Çalışma alanı |
| Cariler | Tüm cariler, Müşteriler, Tedarikçiler, Potansiyel müşteriler | Liste |
| Cariler | Cari kartı | Kayıt: bölümler "Genel", "Adresler", "İletişim kişileri", "Ticari koşullar", "Banka hesapları", "Risk", "KVKK", "Ek bilgiler"; bağlam panelinde bakiye ve risk özeti (finance kuruluysa genişleme noktası), son belgeler |
| İşlemler | Mükerrer kayıt denetimi, Toplu güncelleme (grup, temsilci, ödeme koşulu) | Liste |
| Kurulum | Cari grupları, Segmentler, Cari ayarları | Liste |

Hızlı filtre alanları: cari kodu, unvan, VKN/TCKN, telefon. TCKN, IBAN ve hesap no şifreli saklanır; TCKN yalnızca tam numarayla bulunur.

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Sorgu | `GetPartner(id)` | Kart özeti: kod, unvan, vergi kimliği, roller, para birimi, varsayılan koşullar |
| Sorgu | `FindPartners(filter)` | Lookup için: kod veya unvan ile başlayan, rol filtresi |
| Sorgu | `GetPartnerAddresses(id, type?)` | Adresler |
| Sorgu | `GetPartnerCredit(id)` | Kredi limiti ve risk durumu (kullanılan tutar `finance`'tan gelir; bu sorgu yalnızca tanımı döner) |
| Sorgu | `GetPartnerTaxProfile(id)` | Vergi kimliği, vergi dairesi, ülke, tevkifat grubu (belirlenmiş alıcı mı) |
| Komut | `CreatePartner`, `UpdatePartner` | crm ve portal tarafından da kullanılır |
| Komut | `SetPartnerRiskStatus(id, status, reason)` | finance'tan otomatik risk bloke kuralı için |
| Olay | `contacts.partner-created.v1` | id, kod, unvan, roller |
| Olay | `contacts.partner-updated.v1` | değişen alan adları |
| Olay | `contacts.partner-risk-changed.v1` | eski/yeni durum, gerekçe |
| Olay | `contacts.partners-merged.v1` | kalan ve birleşen kart |
| Genişleme noktası | `contacts.partner-panel` | Cari kartında başka modüllerin paneli (crm, helpdesk) |

## İzinler

`contacts.partner.read|create|update|delete|export|import`, `contacts.partner.merge`, `contacts.partner.risk` (risk durumu ve limit değiştirme), `contacts.partner.anonymize`, `contacts.settings.manage`. Kayıt kuralı: "yalnızca kendi müşterileri" (`sales_rep_user_id`).

## Ayarlar

Cari kodu serisi, zorunlu alanlar (telefon, e-posta, adres), mükerrer kontrol ölçütleri (VKN, telefon, e-posta, unvan benzerliği), varsayılan kredi limiti, risk aşımında davranış (uyar / engelle).

## Raporlar

Cari listesi (gruplu), eksik bilgili cariler, kredi limiti tanımlı cariler, KVKK rıza durumu, yeni cari sayısı (dönemsel).

## Bildirimler

Risk durumu değişti → satış temsilcisi ve finans; mükerrer şüphesi → cari ayarlarında tanımlı sorumlu.

## Türkiye'ye özgü

VKN/TCKN doğrulama ve tekillik; vergi dairesi; MERSİS; IBAN; e-Fatura mükellefi bilgisi (`edocument` panel olarak gösterir); KVKK aydınlatma ve ticari elektronik ileti izni (İYS) alanları.

## Özel alanlar

Cari kartı, adres, iletişim kişisi.

## Kabul kriterleri

1. Aynı VKN ile ikinci aktif cari açılamaz; hata mevcut kartın bağlantısını verir.
2. Geçersiz VKN, TCKN ve IBAN kaydedilemez; hata alan altında gösterilir.
3. "Kendi müşterileri" kuralı olan temsilci başka temsilcinin carisini listede göremez ve URL ile açamaz (403).
4. Birleştirme, açık belge varsa reddedilir; yoksa kaybeden kart pasife alınır ve olay yayınlanır.
5. Excel'den 1.000 cari içe aktarılır; hatalı satırlar satır numarasıyla raporlanır.
6. Anonimleştirilen gerçek kişi kartında ad, telefon, e-posta maskelenir; geçmiş faturalar açılmaya devam eder.

## Sürüm aşamaları

- **MVP:** Cari kartı, adres, iletişim kişisi, banka hesabı, ticari koşullar, kredi limiti tanımı, risk durumu, gruplar, içe/dışa aktarma.
- **v1.1:** Mükerrer denetimi ve birleştirme, segmentler, KVKK rıza kayıtları, toplu güncelleme.
- **Sonra:** Harita üzerinde adres, adres doğrulama servisi, İYS entegrasyonu.
