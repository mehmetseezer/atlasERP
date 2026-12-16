# portal · Müşteri portalı

## Amaç ve kapsam

Müşterilerin (ve v1.1'de tedarikçilerin) kendi verilerini güvenli bir web arayüzünde görmesini ve sınırlı işlem yapmasını sağlar. Kapsam:

- Portal kullanıcısı: cari iletişim kişisine bağlı dış kullanıcı; davet e-postası, parola ve iki adımlı doğrulama (Core kimlik).
- Görüntüleme: teklifler (kabul/ret ve e-imza onayı), siparişler ve sevk durumu, faturalar ve PDF indirme, cari ekstre ve açık kalemler, destek biletleri.
- İşlem: teklif kabulü, yeni destek talebi, tekrar sipariş (sepet: önceki sipariş satırlarından teklif talebi), adres ve iletişim bilgisi güncelleme talebi.
- Bildirim tercihleri ve KVKK aydınlatma/rıza yönetimi.
- Ödeme bağlantısı: sanal POS ile fatura ödemesi (sonraki sürüm).

## Kapsam dışı

- B2C e-ticaret mağazası: kapsam dışı.
- Tedarikçi portalı (sipariş onayı, sevk bildirimi): sonraki sürüm.

## Bağımlılıklar

Zorunlu: `base`, `contacts`. Opsiyonel: `sales`, `finance`, `helpdesk`. Komut verdiği: `sales` (`CreateQuotation`, teklif kabulü için onay komutu), `helpdesk` (`CreateTicket`). Dinlediği olay yoktur; veriler sorgu sözleşmeleriyle okunur.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`portal_users`** | Portal kullanıcısı | `partner_id`, `contact_person_id`, `email`, `core_identity_id`, `status` (`invited`, `active`, `disabled`), `last_login_at`, `permissions` (siparişler, faturalar, ekstre, biletler) |
| `portal_invitations` | Davet | `portal_user_id`, `token_hash`, `expires_at`, `accepted_at` |
| `portal_change_requests` | Bilgi güncelleme talebi | `portal_user_id`, `type`, `payload` (ayrı alan kolonları), `status`, `reviewed_by` |
| `portal_access_log` | Erişim kaydı | `portal_user_id`, `at`, `action`, `object_ref`, `ip` |

## Durum makinesi

Portal kullanıcısı: `invited` → `active` → `disabled`. Değişiklik talebi: `pending` → `approved` (contacts güncellenir) · `rejected`.

## İş kuralları

1. Portal kullanıcısı yalnızca kendi carisinin (ve ayarla bağlı alt carilerin) verisini görür; her sorgu cari kimliğiyle filtrelenir ve testle doğrulanır.
2. İç kullanıcı oturumu ile portal oturumu ayrıdır (ayrı çerez, ayrı adres öneki `/portal`); portal kullanıcısı iç ekranlara erişemez.
3. Davet bağlantısı tek kullanımlıktır ve 7 gün geçerlidir; token veritabanında özetlenmiş (hash) tutulur.
4. Teklif kabulü, teklif geçerlilik tarihi içinde ve teklif durumu `sent` iken yapılabilir; kabul edenin adı, IP ve zamanı teklife yazılır.
5. Bilgi değişikliği doğrudan carinin kartını değiştirmez; talep iç kullanıcı onayıyla uygulanır.
6. Fatura PDF'i finance'tan, e-belge durumu edocument sorgusundan (kuruluysa) okunur; portal veri kopyalamaz.
7. Erişim kaydı tutulur ve 2 yıl saklanır (ayar).

## Ekranlar ve menü

Portal ayrı bir kabukla açılır (aynı tasarım sistemi, sade üst çubuk, kenar menü yok).

| Sayfa | İçerik |
|---|---|
| Özet | Açık siparişler, vadesi gelen faturalar, açık talepler |
| Teklifler | Liste, ayrıntı, kabul/ret |
| Siparişler | Liste, ayrıntı, sevk durumu |
| Faturalar | Liste, PDF, ödeme durumu |
| Ekstre | Dönem seçimli cari ekstre |
| Destek | Talepler, yeni talep, yazışma |
| Hesabım | Bilgiler, kullanıcılar (ana kullanıcı), bildirim tercihleri, KVKK |

İç tarafta: **Portal** modülü altında Portal kullanıcıları, Davetler, Değişiklik talepleri, Erişim kaydı.

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Olay | `portal.user-activated.v1` | |
| Olay | `portal.quotation-accepted.v1` | sales bu olayı dinlemez; kabul `sales` komutuyla yapılır, olay bilgi amaçlıdır |
| Olay | `portal.change-requested.v1` | |

## İzinler

İç: `portal.user.read|invite|disable`, `portal.request.review`, `portal.settings.manage`. Portal kullanıcısının yetkileri `portal_users.permissions` ile cari bazında verilir ve iç rol sistemine karışmaz.

## Ayarlar

Portal adresi ve logosu, görünür bölümler, davet süresi, iki adımlı doğrulama zorunluluğu, alt carilerin görünürlüğü, erişim kaydı saklama süresi.

## Raporlar

Aktif portal kullanıcıları, giriş sıklığı, portaldan kabul edilen teklifler, portaldan açılan talepler.

## Bildirimler

Davet → iletişim kişisi; yeni fatura / teklif → portal kullanıcısı (tercihe göre); değişiklik talebi → satış temsilcisi.

## Türkiye'ye özgü

KVKK aydınlatma metni onayı ve kayıt; e-Fatura/e-Arşiv PDF ve XML indirme.

## Özel alanlar

Yoktur.

## Kabul kriterleri

1. A carisinin portal kullanıcısı B carisinin fatura adresini doğrudan çağırdığında 404 alır.
2. Davet bağlantısı ikinci kez kullanılamaz.
3. Geçerlilik tarihi geçmiş teklif kabul edilemez.
4. Portal kullanıcısı iç ekran adresine gittiğinde portal girişine yönlendirilir.

## Sürüm aşamaları

- **MVP (Sonraya katmanında):** Davet, giriş, teklifler, siparişler, faturalar, ekstre.
- **v1.1:** Destek talepleri, teklif kabulü, değişiklik talepleri, tedarikçi portalı ön çalışması.
- **Sonra:** Sanal POS ile ödeme, tedarikçi portalı, mobil uygulama.
