# Modül bölümlerinin okunuşu

Kısım II'deki her modül bölümü aynı başlıkları aynı sırayla kullanır. Bir başlık modülde anlamsızsa "yok" yazılır; başlık atlanmaz.

| Başlık | İçerik |
|---|---|
| Amaç ve kapsam | Modülün çözdüğü iş problemi ve içerdiği süreçler |
| Kapsam dışı | Modülün bilerek yapmadığı işler ve bunların hangi modülde olduğu |
| Bağımlılıklar | Zorunlu ve opsiyonel bağımlılıklar, verdiği komutlar, dinlediği olaylar |
| Varlıklar | Tablolar ve önemli alanlar; **kalın** tablolar aggregate köküdür |
| Durum makinesi | Belge durumları ve geçiş komutları |
| İş kuralları | Doğrulanması zorunlu kurallar; her kural bir test ile kanıtlanır |
| Ekranlar ve menü | Menü yapısı ve her sayfanın kalıbı (Bölüm 3.4) |
| Sözleşmeler | `contracts` klasöründeki komut, sorgu ve olaylar |
| İzinler | `registration/permissions.ts` içeriği |
| Ayarlar | Modül parametreleri (`<modül>_settings`, şirket bazında) |
| Raporlar | Modülün standart raporları |
| Bildirimler | Hangi olayda kime bildirim gider |
| Türkiye'ye özgü | Mevzuat ve yerel uygulama gereksinimleri |
| Özel alanlar | ADR-0010'a göre özel alan eklenebilen varlıklar |
| Kabul kriterleri | Modülün "tamamlandı" sayılması için otomatik testle kanıtlanacak senaryolar |
| Sürüm aşamaları | MVP (ilk yayın), v1.1 ve sonrası |

Alan listelerinde ortak alanlar (`id`, `company_id`, `version`, `created_at`, `updated_at`, `created_by`, `updated_by`) tekrar yazılmaz; her tabloda vardır. Belge tablolarında ayrıca `status`, `number`, `document_date` bulunur ve yalnızca farklıysa yazılır.

# Kısım II · Modüller {.unnumbered .part}

# base · Temel

## Amaç ve kapsam

`base`, bütün iş modüllerinin paylaştığı iş temelidir (Mimari Kitapçık 11.5). Zorunlu ve ilk başlayan modüldür; kurulu değilse uygulama READY olmaz. Kapsamı:

- Şirket (tüzel kişi), şube ve şirket ayarları.
- Kullanıcı, rol, izin ataması, kullanıcı tercihleri (Aşama 6 kimlik ve yetki ile birlikte).
- Ülke, il, ilçe, vergi dairesi, banka listesi (global ana veri).
- Para birimi ve döviz kurları.
- Ölçü birimi kategorileri ve birimleri, birim çevrimleri.
- Vergi tanımları (KDV, tevkifat, ÖTV, stopaj, damga) ve istisna kodları.
- Ödeme koşulları ve teslim koşulları (Incoterms).
- Numara serisi tanımları (sayaç Core'da).
- Onay motoru (kurallar, adımlar, vekâlet).
- Ortak etkinlik akışı, ekler, etiketler ve not şablonları için yönetim ekranları.
- Masraf merkezi ve departman gibi analitik boyutların tanımı.

## Kapsam dışı

- Cari kartı (`contacts`). Eski sistemdeki partner, adres ve banka hesabı tabloları `contacts`'a taşınır.
- Hesap planı ve muhasebe hesapları (`accounting`). Vergi tanımındaki hesap alanları yalnızca `accounting` kuruluysa doldurulur.
- API anahtarı, webhook ve oturum yönetimi (Core güvenlik katmanı).
- Kiracı (tenant) yönetimi: ADR-0013 ile kaldırıldı.

## Bağımlılıklar

Zorunlu ve opsiyonel bağımlılığı yoktur. Hiçbir modüle komut vermez, hiçbir olayı dinlemez.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`base_companies`** (global) | Şirket | `code`, `legal_name`, `trade_name`, `tax_office_id`, `tax_number`, `mersis_no`, `trade_registry_no`, `address`, `phone`, `email`, `website`, `logo_file_id`, `currency_code` (yerel para), `country_code`, `timezone`, `fiscal_year_start` (ay), `edocument_profile` (e-Fatura, e-Arşiv, e-İrsaliye, e-Defter kullanım işaretleri) |
| `base_branches` | Şube | `code`, `name`, `address`, `sgk_workplace_no` (payroll için) |
| **`base_users`** (global) | Kullanıcı (kimlik verisi Core'da) | `name`, `email`, `phone`, `locale`, `timezone`, `is_active`, `default_company_id` |
| `base_user_companies` (global) | Kullanıcının yetkili olduğu şirketler | `user_id`, `company_id`, `is_default` |
| **`base_roles`** | Rol | `name`, `description`, `template_key` (şablondan geliyorsa) |
| `base_role_permissions` | Role atanmış izinler | `role_id`, `permission` |
| `base_user_permissions` | Kişiye verilen ya da kişiden alınan izinler (ADR-0036) | `user_id`, `company_id`, `permission`, `effect` |
| `base_access_delegates` | Kullanıcının yetkilerini dağıtabildiği modüller | `user_id`, `company_id`, `module` (`*` hepsi) |
| `base_user_roles` | Kullanıcı–rol (şirket bazında) | `user_id`, `role_id` |
| `base_record_rules` | Kayıt düzeyi kısıt | `role_id`, `resource`, `rule` (`own`, `department`, `warehouses:[…]`) |
| `base_countries`, `base_cities`, `base_districts` (global) | Coğrafi liste | ISO 3166 kodu, plaka kodu |
| `base_tax_offices` (global) | Vergi dairesi | `code`, `name`, `city_id` |
| `base_banks` (global) | Banka listesi | `eft_code`, `name`, `swift` |
| `base_currencies` (global) | Para birimi | ISO 4217 `code`, `name`, `symbol`, `minor_units` |
| `base_currency_rates` | Döviz kuru | `currency_code`, `date`, `type` (`buying`, `selling`, `effective_buying`, `effective_selling`), `rate`, `source` (`tcmb`, `manual`) |
| `base_uom_categories` (global) | Birim kategorisi | `name` (adet, ağırlık, hacim, uzunluk, alan, zaman) |
| `base_uoms` (global) | Ölçü birimi | `category_id`, `code` (UN/ECE Rec 20 kodu, e-Fatura için: C62 adet, KGM kg, MTR metre, LTR litre, MTK m², HUR saat), `name`, `ratio`, `is_reference`, `rounding` |
| **`base_taxes`** | Vergi tanımı | Bölüm 6.1'deki alanlar |
| `base_tax_exemptions` (global) | İstisna / muafiyet kodları | `code`, `name`, `type` |
| `base_payment_terms` | Ödeme koşulu | `name`, satırlar: `percent`, `days`, `day_of_month` (örnek: %50 peşin, %50 30 gün) |
| `base_incoterms` (global) | Teslim koşulu | `code` (EXW, FCA, DAP…), `name` |
| `base_sequences` | Numara serisi tanımı | `document_type`, `prefix`, `pattern`, `padding`, `reset` (`yearly`, `never`), `branch_id` |
| `base_dimensions` | Analitik boyut | `type` (`cost_center`, `department`, `project_code`, `region`), `code`, `name`, `parent_id` |
| **`base_approval_rules`** | Onay kuralı | `document_type`, `conditions`, `priority`, satırlar: adım, onaylayıcı türü, süre |
| `base_approval_requests` | Onay talebi | `document_type`, `document_id`, `rule_id`, `step`, `status`, `requested_by` |
| `base_approval_actions` | Onay işlemi | `request_id`, `user_id`, `on_behalf_of`, `action` (`approve`, `reject`), `comment` |
| `base_delegations` | Vekâlet | `user_id`, `delegate_id`, `from`, `to`, `document_types` |
| `base_tags` | Etiket | `name`, `color` |
| `base_settings` | Şirket ayarları | anahtar–değer, tipli |

## Durum makinesi

Onay talebi: `pending` → (`approve` son adım) → `approved` · `pending` → (`reject`) → `rejected` · `pending` → (`withdraw`, belge sahibi) → `withdrawn` · `pending` → (süre aşımı) → bir üst adım.

## İş kuralları

1. Bir kurulumda en az bir şirket ve en az bir sistem yöneticisi bulunmalıdır; son sistem yöneticisinin rolü kaldırılamaz.
2. Şirketin yerel para birimi, şirkete ait ilk mali belge onaylandıktan sonra değiştirilemez.
3. VKN 10 hane ve algoritmik olarak geçerli olmalıdır; şahıs şirketinde TCKN 11 hane ve geçerli olmalıdır.
4. Döviz kuru, TCMB günlük kur dosyasından iş günlerinde otomatik alınır (zamanlanmış görev, saat ayarlanabilir); hafta sonu ve tatilde son iş gününün kuru kullanılır. Elle girilen kur `source = manual` ile işaretlenir ve otomatik kurun üzerine yazılmaz.
5. Birim çevrimi yalnızca aynı kategoride yapılır; kategoriler arası çevrim (adet ↔ kg) ürün bazında `product` modülünde tanımlanır.
6. Vergi oranı değiştirilemez; yeni geçerlilik tarihli kayıt eklenir. Kullanımda olan vergi silinemez, pasife alınır.
7. Numara serisinin şablonu, seri kullanılmaya başladıktan sonra yalnızca bir sonraki dönem için değiştirilebilir.
8. Onay kuralları öncelik sırasıyla değerlendirilir; bir belgeye ilk eşleşen kural uygulanır. Eşleşen kural yoksa belge onaysız `confirmed` olur.
9. Vekâlet döneminde vekil, asıl kullanıcının onay taleplerini görür; asıl kullanıcı da görmeye devam eder; ilk işlem geçerlidir.

## Ekranlar ve menü

Modül seçicide **Sistem yönetimi** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Sistem yönetimi çalışma alanı (kullanıcı sayısı, bekleyen onaylar, kur güncelleme durumu, kurulu modüller) | Çalışma alanı |
| Kuruluş | Şirketler, Şubeler | Liste, Kayıt |
| Kullanıcılar ve yetki | Kullanıcılar, Roller, Yetki yönetimi (kullanıcının modül yetkileri, yetki dağıtma hakkı), Kayıt kuralları, Vekâletler | Liste, Kayıt |
| Onay | Onay kuralları, Onay talepleri (tümü), Onayımı bekleyenler | Liste, Kayıt |
| Finansal ana veri | Para birimleri, Döviz kurları, Vergiler, Ödeme koşulları, Teslim koşulları | Liste, Kayıt |
| Genel ana veri | Ülkeler ve iller, Vergi daireleri, Bankalar, Ölçü birimleri, Analitik boyutlar, Etiketler | Liste |
| Kurulum | Numara serileri, Şirket ayarları, Modüller (kurma, açma, kapatma ve yeniden başlatma), Denetim kaydı | Liste, Kayıt |

Ana sayfadaki "Onayımı bekleyenler" kutucuğu bütün modüllerin onay taleplerini tek listede toplar.

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Sorgu | `GetCompany`, `ListCompanies`, `GetCompanySettings` | Şirket bilgisi ve e-belge profili |
| Sorgu | `GetCompanyLogo` | Belge çıktılarının antetine basılan logo |
| Komut | `SetCompanyLogo`, `RemoveCompanyLogo` | Çalışılan şirketin logosu (PNG, JPEG) |
| Sorgu | `GetUser`, `ListUsersByRole`, `GetManagerOf(userId)` | Kullanıcı; yönetici bilgisi hr kuruluysa hr'den, değilse rol kuralından |
| Sorgu | `GetCurrencyRate`, `ConvertMoney` | Kur ve tutar çevrimi |
| Sorgu | `GetUom`, `ConvertQuantity` | Birim ve aynı kategori içinde çevrim |
| Sorgu | `GetTax`, `ResolveTaxes(context)` | Bağlama (alış/satış, cari statüsü, ürün vergi grubu, tutar, tarih) göre uygulanacak vergiler |
| Sorgu | `GetPaymentTerm`, `ComputeDueDates(termId, date, amount)` | Vade taksitleri |
| Sorgu | `NextSequencePreview(documentType)` | Numara önizlemesi (kesin numara değildir) |
| Komut | `RequestApproval(documentType, documentId, context)` | Belgeyi onay akışına sokar |
| Komut | `WithdrawApproval(requestId)` | Talebi geri çeker |
| Olay | `base.company-updated.v1` | Şirket adı, adresi, e-belge profili değişti |
| Olay | `base.currency-rates-imported.v1` | Günlük kur alındı (tarih, para birimleri) |
| Olay | `base.approval-requested.v1` | Onay talebi oluştu (belge türü, belge id, adım, onaylayıcılar) |
| Olay | `base.approval-granted.v1` | Son adım onaylandı |
| Olay | `base.approval-rejected.v1` | Talep reddedildi (gerekçe) |
| Olay | `base.approval-withdrawn.v1` | Talep sahibi talebi geri çekti; sahip modül belgeyi taslağa döndürür |
| Olay | `base.user-deactivated.v1` | Kullanıcı pasife alındı (açık onaylar ve atamalar devredilmeli) |

## İzinler

`base.company.read|manage`, `base.user.read|manage`, `base.role.read|manage`, `base.access.manage` (rolle verilmez, kişiye modül seçilerek verilir), `base.module.manage` (yalnızca sistem yöneticisi verir), `base.approval-rule.manage`, `base.approval.read` (kendi talepleri), `base.approval.read-all`, `base.currency.read|manage`, `base.tax.read|manage`, `base.master-data.manage` (ülke, birim, banka, vergi dairesi, ödeme ve teslim koşulu, boyut, etiket), `base.sequence.manage`, `base.settings.manage`, `base.audit.read`.

## Ayarlar

Varsayılan şirket saat dilimi, belge dili, kur türü tercihi (satışta döviz satış, alışta döviz alış), TCMB kur alma saati, izin verilen ek türleri ve boyutu, oturum süreleri (Core'a iletilir), e-belge profili işaretleri.

## Raporlar

Kullanıcı–rol–izin matrisi; onay süreleri (adım bazında ortalama bekleme); denetim kaydı (kullanıcı, tarih, modül, kayıt filtresiyle).

## Bildirimler

Onay talebi → onaylayıcılar; onay/ret → talep sahibi; süre aşımı → üst adım ve talep sahibi; kur alınamadı → sistem yöneticisi.

## Türkiye'ye özgü

TCMB kurları; vergi dairesi listesi; il/ilçe ve plaka kodları; VKN/TCKN doğrulaması; MERSİS numarası; UN/ECE birim kodları (e-Fatura); KDV ve tevkifat parametreleri; e-belge profili.

## Özel alanlar

Şirket, şube, kullanıcı.

## Kabul kriterleri

1. Kurulum sihirbazı ilk şirketi, ilk yöneticiyi, şablon rolleri, ülke/il/ilçe, vergi daireleri, para birimleri, birimler ve 2026 vergi tanımlarını eksiksiz yükler.
2. Aynı kullanıcı iki şirkette farklı rollerle çalışır; şirket değiştirdiğinde menü ve izinler değişir.
3. TCMB kuru alınır; tatil günü belge tarihi için son iş günü kuru döner; elle girilen kur ezilmez.
4. Geçmiş tarihli belge için eski KDV oranı (%18), yeni tarihli belge için yeni oran (%20) seçilir.
5. Tutar sınırlı onay kuralı: 100.000 TRY altı satış siparişi onaysız, üstü satış müdürü onayına düşer; oluşturan kişi kendi belgesini onaylayamaz; vekil onayı akışta "vekâleten" görünür.
6. Son sistem yöneticisinin rolü kaldırılamaz.
7. Yetki dağıtma hakkı olan kullanıcı yalnızca kendisine verilen modüllerde, yalnızca başkalarının yetkisini değiştirir.
8. Kapatılan modül, ona zorunlu bağlı modüllerle birlikte kapanır; verisi silinmez ve yeniden açılınca kaldığı yerden sürer.

## Sürüm aşamaları

- **MVP:** Şirket, kullanıcı, rol, izin, ülke/il/vergi dairesi, para ve kur (TCMB), birim, vergi, ödeme koşulu, numara serisi, onay motoru (sıralı adım, rol, tutar koşulu).
- **v1.1:** Vekâlet, süre aşımı, kayıt kuralları (departman), analitik boyutlar, etiketler.
- **Sonra:** Kullanıcının kayıtlı liste görünümleri, zamanlanmış rapor e-postaları.
