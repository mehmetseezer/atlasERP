# helpdesk · Destek

## Amaç ve kapsam

Müşterilerden ve iç kullanıcılardan gelen talepleri (bilet) tek kuyrukta toplar, ekiplere dağıtır, hizmet seviyesi (SLA) sürelerine göre izler ve çözer. Kapsam:

- Bilet: kanal (e-posta, portal, telefon, web formu), müşteri ve iletişim kişisi, konu, kategori, öncelik, ekip, atanan, etiketler, ilgili sipariş veya ürün.
- E-posta ile bilet: destek adresine gelen e-posta bilet açar, yanıtlar aynı bilete yazılır (Core e-posta gelen kutusu).
- SLA politikaları: ilk yanıt ve çözüm süreleri; öncelik, müşteri grubu ve kategoriye göre; çalışma saatleri ve tatiller; duraklatma durumları (müşteri bekleniyor).
- Ekipler ve atama kuralları: sırayla, en az yüklü, beceri/kategoriye göre, elle.
- Yanıt şablonları (makro), iç not ve müşteriye görünür yanıt ayrımı.
- Bilgi bankası: makale, kategori, portalda yayın, bilet çözümünden makale önerisi.
- Müşteri memnuniyeti anketi (çözüm sonrası 1–5 puan).
- Birleştirme (mükerrer bilet), bölme, ilişkili biletler.

## Kapsam dışı

- Saha servisi ve yedek parça: sonraki sürüm (maintenance ve stock ile).
- Telefon santrali entegrasyonu: sonraki sürüm.
- Canlı sohbet: sonraki sürüm.

## Bağımlılıklar

Zorunlu: `base`, `contacts`. Opsiyonel: `hr` (çalışma takvimi, izinli kullanıcılar), `sales`, `project`. Komut verdiği: `project` (`LogTime`). Dinlediği olay: `sales.order-confirmed.v1` (destek paketi içeren siparişte müşteriye SLA politikası atanır).

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`helpdesk_tickets`** | Bilet | `number`, `subject`, `description`, `channel`, `partner_id`, `contact_person_id`, `requester_email`, `category_id`, `priority` (`low`, `normal`, `high`, `urgent`), `team_id`, `assignee_user_id`, `status`, `sla_policy_id`, `first_response_due`, `resolution_due`, `first_responded_at`, `resolved_at`, `closed_at`, `sla_breached`, `paused_seconds`, `related_ref` (sipariş, ürün, proje), `merged_into_id`, `csat_score`, `csat_comment` |
| `helpdesk_messages` | Yazışma | `ticket_id`, `author_type` (`customer`, `agent`, `system`), `author_id`, `body`, `is_internal`, `attachments`, `email_message_id` |
| `helpdesk_teams` | Ekip | `name`, `email_alias`, `member_ids`, `assignment` (`round_robin`, `least_loaded`, `manual`), `working_calendar_id` |
| `helpdesk_categories` | Kategori | `name`, `parent_id`, `default_team_id`, `default_priority` |
| `helpdesk_sla_policies` | SLA | `name`, `conditions` (öncelik, kategori, cari grubu ayrı kolonlarda), `first_response_minutes`, `resolution_minutes`, `pause_statuses`, `calendar_id` |
| `helpdesk_macros` | Yanıt şablonu | `name`, `body`, `actions` (durum, etiket, atama) |
| **`helpdesk_articles`** | Bilgi bankası | `title`, `body`, `category_id`, `status` (`draft`, `published`, `archived`), `is_public`, `views`, `helpful_count` |
| `helpdesk_partner_slas` | Müşteri SLA ataması | `partner_id`, `policy_id`, `valid_from`, `valid_to`, `source_ref` |

## Durum makinesi

`new` → `open` (atandı) → `pending_customer` (SLA duraklar) ↔ `open` → `resolved` (müşteri 7 gün içinde yanıt verirse `open`'a döner, ayar) → `closed`. `cancelled` (spam, mükerrer → birleştirme).

## İş kuralları

1. SLA süresi ekibin çalışma takviminde (mesai saatleri, resmî tatiller) işler; `pause_statuses` içindeki durumlarda duraklar.
2. İlk yanıt, müşteriye görünür ilk temsilci mesajıdır; iç not ilk yanıt sayılmaz.
3. SLA hedefinin %80'ine gelindiğinde uyarı, aşıldığında `sla_breached = true` ve bildirim; aşım geri alınmaz.
4. Atama kuralları ekip bazındadır; "en az yüklü" açık bilet sayısına göre çalışır, izinli kullanıcı (hr kuruluysa sorgu) atlanır.
5. Müşteri e-postası bilinen iletişim kişisiyle eşleşirse bilet cariye bağlanır; eşleşmezse cari boş kalır ve temsilci bağlar.
6. Kapalı bilete gelen e-posta yeni bilet açar ve eskisiyle ilişkilendirir.
7. Bilette harcanan süre (temsilci girer) proje bağlıysa `project.LogTime` ile zaman kaydı olarak gider; project yoksa yalnızca bilette tutulur.
8. Birleştirmede yazışmalar ana bilete taşınır, birleşen bilet `cancelled` ve `merged_into_id` dolu olur.
9. Memnuniyet anketi bilet `resolved` olunca gönderilir (ayar); yanıt bilete yazılır.

## Ekranlar ve menü

Modül seçicide **Destek** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Destek çalışma alanı (biletlerim, atanmamış biletler, SLA'sı yaklaşan, bugün çözülen, memnuniyet ortalaması) | Çalışma alanı |
| Biletler | Biletlerim, Ekibimin biletleri, Tüm biletler | Liste, Kanban, Kayıt (yazışma akışı, sağda müşteri paneli: açık siparişler, geçmiş biletler) |
| Bilgi bankası | Makaleler | Liste, Kayıt |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Ekipler, Kategoriler, SLA politikaları, Yanıt şablonları, Çalışma takvimleri, E-posta adresleri | Liste, Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `CreateTicket(data, channel)` | portal, web formu |
| Sorgu | `ListTicketsByPartner(partnerId)` | contacts paneli, portal |
| Olay | `helpdesk.ticket-created.v1`, `helpdesk.ticket-resolved.v1`, `helpdesk.ticket-closed.v1` | |
| Olay | `helpdesk.sla-breached.v1` | |
| Genişleme noktası | `contacts.partner-panel` (sağlar: açık biletler) | |

## İzinler

`helpdesk.ticket.read|create|update|assign|close|delete|export`, `helpdesk.ticket.read_all`, `helpdesk.article.read|manage|publish`, `helpdesk.report`, `helpdesk.settings.manage`. Kayıt kuralları: "atandığım biletler", "ekibimin biletleri", "tümü".

## Ayarlar

Bilet numara serisi, otomatik kapanma süresi, yeniden açma süresi, anket gönderimi, varsayılan ekip ve öncelik, e-posta adresleri ve imza.

## Raporlar

Bilet hacmi (kanal, kategori, ekip), ilk yanıt ve çözüm süreleri, SLA uyum oranı, temsilci performansı, memnuniyet puanı, yeniden açılma oranı, bilgi bankası makale kullanımı.

## Bildirimler

Bilet atandı → temsilci; müşteri yanıtladı → temsilci; SLA %80 → temsilci ve ekip lideri; SLA aşıldı → ekip lideri; bilet çözüldü → müşteri (e-posta).

## Türkiye'ye özgü

KVKK kapsamında müşteri yazışmalarının saklama süresi (ayar); tüketici şikâyetlerinde 30 günlük yanıt süresi için hazır SLA şablonu.

## Özel alanlar

Bilet, makale.

## Kabul kriterleri

1. Cuma 17:30'da açılan, 4 iş saatlik SLA'lı bilet (mesai 09:00–18:00) Pazartesi 12:30'da hedefe ulaşır.
2. `pending_customer` durumunda geçen süre SLA'dan düşülür.
3. İç not ilk yanıt zamanını doldurmaz.
4. Bilinen iletişim kişisinden gelen e-posta, cariye bağlı bilet açar; aynı başlıkla gelen yanıt aynı bilete yazılır.
5. Proje bağlı bilette girilen 2 saat, projede `source = helpdesk` zaman kaydı oluşturur.

## Sürüm aşamaları

- **MVP:** Bilet, e-posta ile bilet ve yanıt, ekip ve atama, SLA (çalışma takvimiyle), yanıt şablonları.
- **v1.1:** Bilgi bankası, memnuniyet anketi, birleştirme, project zaman kaydı, sales olayından müşteri SLA'sı.
- **Sonra:** Canlı sohbet, santral entegrasyonu, saha servisi.
