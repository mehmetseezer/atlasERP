# crm · Müşteri ilişkileri

## Amaç ve kapsam

Satıştan önceki süreci yönetir: potansiyel müşteriyi (aday) yakalamak, nitelendirmek, fırsata çevirmek, fırsatı aşamalarla izleyip teklife ve siparişe bağlamak. Kapsam:

- Aday (lead): kaynak (web formu, fuar, telefon, kampanya, referans), nitelendirme, puanlama, mükerrer kontrolü, cariye ve fırsata dönüştürme.
- Fırsat: huni aşamaları (şirket tanımlı), olasılık, beklenen gelir, beklenen kapanış tarihi, rakipler, kayıp nedeni.
- Satış ekipleri ve hedefler (dönemsel gelir ve adet hedefi).
- Aktivite planlama: arama, toplantı, e-posta, görev; takvim görünümü; sonraki adım zorunluluğu (ayar).
- Kampanya: hedef kitle (segment), kanal, bütçe, adaylar ve fırsatlarla ilişkilendirme, kampanya getirisi.
- Teklife dönüşüm: fırsattan `sales.CreateQuotation`; teklif durumu olaylarla fırsata yansır.
- Web formu ve e-posta ile aday oluşturma (Core e-posta gelen kutusu entegrasyonu üzerinden).

## Kapsam dışı

- Teklif ve siparişin kendisi: `sales`.
- Pazarlama otomasyonu (toplu e-posta gönderimi, drip kampanya): sonraki sürüm; v1'de dışa aktarma ile harici araca.
- Müşteri hizmetleri talepleri: `helpdesk`.

## Bağımlılıklar

Zorunlu: `base`, `contacts`, `product` (fırsatta ilgilenilen ürünler), `sales` (teklif, ekip ve hedefler). Komut verdiği: `sales` (`CreateQuotation`), `contacts` (`CreatePartner`). Dinlediği olaylar: `sales.quotation-sent.v1`, `sales.quotation-won.v1`, `sales.quotation-lost.v1`, `sales.order-confirmed.v1`.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`crm_leads`** | Aday | `number`, `title`, `company_name`, `contact_name`, `email`, `phone`, `source_id`, `campaign_id`, `owner_user_id`, `team_id`, `score`, `status`, `disqualify_reason`, `partner_id` (dönüştürüldüyse), `opportunity_id`, `consent_marketing` (KVKK/İYS rızası), `utm_*` |
| **`crm_opportunities`** | Fırsat | `number`, `name`, `partner_id`, `contact_person_id`, `stage_id`, `probability`, `expected_revenue` (Money), `currency_code`, `expected_close`, `owner_user_id`, `team_id`, `campaign_id`, `lead_id`, `lost_reason_id`, `lost_note`, `won_at`, `lost_at`, `quotation_refs` |
| `crm_opportunity_products` | İlgilenilen ürün | `opportunity_id`, `variant_id`, `qty`, `estimated_price` |
| `crm_stages` | Aşama | `name`, `sequence`, `probability`, `is_won`, `is_lost`, `team_id` (ekibe özel huni), `required_fields` |
| `crm_lost_reasons` | Kayıp nedeni | `name`, `is_active` |
| `crm_sources` | Kaynak | `name`, `kind` |
| **`crm_activities`** | Aktivite | `type` (`call`, `meeting`, `email`, `task`), `subject`, `related_type`, `related_id`, `due_at`, `done_at`, `owner_user_id`, `outcome`, `duration_min` |
| `crm_scoring_rules` | Puanlama kuralı | `name`, `criterion`, ölçütün değeri, `points` |
| `crm_web_forms` | Web formu | `name`, `title`, sorulan alanlar, `privacy_text`, `source_id`, `campaign_id`, `token`, `submission_count` |
| **`crm_campaigns`** | Kampanya | `name`, `channel`, `start`, `end`, `budget`, `segment_ids`, `status` |
| `crm_competitors` | Rakip | `name`; fırsatla çoka-çok |

## Durum makinesi

Aday: `new` → `contacted` → `qualified` (dönüştür: cari ve/veya fırsat oluşur → `converted`) · `disqualified` (neden zorunlu). Dönüştürülmüş aday salt okunurdur.

Fırsat: aşamalar şirket tanımlıdır; son aşamalar `won` ve `lost` bayraklıdır. `won` → (yeniden açma yetkiyle) önceki aşama; `lost` → neden zorunlu. Teklif kazanıldı olayı fırsatı otomatik `won` yapar (ayar).

## İş kuralları

1. Aday oluşturulurken e-posta, telefon ve şirket adına göre mevcut adaylar ve cariler taranır; eşleşme varsa uyarı ve birleştirme önerisi gösterilir.
2. Puanlama kurallı ve basittir: kaynak, sektör, şirket büyüklüğü, etkileşim (aktivite sayısı) ağırlıkları; puan eşiği üstü "sıcak aday" olarak işaretlenir.
3. Aday dönüştürmede cari bulunursa ona bağlanır; bulunmazsa `contacts.CreatePartner` ile `is_prospect = true` cari oluşturulur. Prospect cari ilk siparişte (sales olayı) müşteri olur: `sales.order-confirmed` dinlenir ve `contacts.UpdatePartner(is_customer = true)` çağrılır.
4. Fırsatın beklenen ağırlıklı geliri = `expected_revenue × probability`. Olasılık varsayılan olarak aşamadan gelir, kullanıcı değiştirebilir (ayar).
5. Aşama zorunlu alanları (ör. "Teklif" aşamasında beklenen gelir ve kapanış tarihi) doldurulmadan aşama ilerlemez.
6. Fırsattan teklif oluşturma `sales.CreateQuotation(source = crm fırsatı)` ile yapılır; teklif satırlarına fırsat ürünleri taşınır. `sales.quotation-sent` fırsatı "Teklif verildi" aşamasına (ayar), `quotation-won` `won`'a, `quotation-lost` neden ile birlikte `lost`'a taşır. Bir fırsatta birden çok teklif olabilir; fırsat ancak tüm açık teklifler kaybedilince otomatik `lost` olur.
7. Sonraki adım kuralı (ayar): açık fırsatın planlanmış bir aktivitesi yoksa çalışma alanında "sahipsiz fırsat" olarak görünür.
8. Pazarlama rızası olmayan adaylar kampanya hedef listelerine alınmaz.
9. Fırsat sahibi değişince eski ve yeni sahibe bildirim gider ve etkinlik akışına yazılır.

### Uygulama notları

- **Ekip ve hedef** kayıtları `sales` modülündedir, `crm` yalnızca okur. Bu yüzden `sales` zorunlu bağımlılıktır.
- **Puan** etkin kural varken aday, aktivite ya da kural değişince yeniden hesaplanır; kural yoksa elle girilen puan kalır. Dökümü
  aday kaydında görünür. Eşik ayardadır (varsayılan 50); aday eşiğe ulaşınca sahibine bildirim gider.
- **Web formu** oturumsuz açılan bir adrestir (ADR-0042); siteye çerçeve olarak eklenebilir. Aydınlatma metni okundu işareti
  zorunludur. Aynı gönderim 10 dakika içinde ikinci aday açmaz. Adres yenilenince eskisi kapanır.
- **Satış tahmini:** açık fırsatın ağırlıklı geliri beklenen kapanış ayına, kazanılan fırsat kapandığı aya yazılır. Tahmine
  girmeyen açık fırsatlar sayfada ayrıca belirtilir. Ekip hedefi varsa toplam ekip hedeflerinden, yoksa kişi hedeflerinden gelir.

- **Takip listesi** (ADR-0084) saklanmaz, kayıtlardan bulunur: günü gelen iş, aranmamış yeni aday, kapanış tarihi geçen fırsat, takip günü gelen
  teklif, sessiz kalan kayıt, sonraki adımı olmayan kayıt. Sessiz kalma süresi (14 gün), yeni adayı arama süresi (1 gün) ve sonraki adım kuralı
  ayardadır. Ulaşılamayan arama sessizliği bozmaz ve puana girmez.
- **Görüşme kaydı** sonucu ve sonraki adımı birlikte yazar. Görüşülen yeni aday "Görüşüldü" olur; sahipsiz kaydı görüşen üstlenir.
- **Fırsata dönüşüm** tek ekrandır: cari, ilgili kişi, fırsat ve istenirse teklif birlikte açılır, biri reddedilirse hiçbiri kalmaz. Potansiyel
  müşteride vergi bilgisi boş kalabilir; sipariş onayında istenir.
- **Kapatma** nedeni aynı ekranda sorar. Kaybedilen fırsatın sonuçlanmamış teklifi uyarılır, kendiliğinden kapanmaz.
- **Aday aktarma** Excel'den yapıştırılan ya da CSV yüklenen listeyi önce denetler. Sorunlu satır varken hiçbir aday açılmaz; kayıtlı aday ya da
  cariyle eşleşen satır atlanır. Sahip: aktaran, boş ya da ekibe sırayla.

## Ekranlar ve menü

Modül seçicide **Müşteri ilişkileri** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | CRM çalışma alanı (sırada kim var, bugün yapılacak, aranacak yeni aday, sıcak aday, açık fırsatlar, bu ay kazanılan), Takip listesi, Görüşme sonucu | Çalışma alanı, Liste |
| Adaylar | Adaylar, Aday aktar | Liste, Kayıt (fırsata dönüştürme ekranı) |
| Fırsatlar | Fırsatlar, Huni | Liste, Kanban (aşamalara sürükle-bırak; kart: ad, cari, tutar, kapanış, sahip), Kayıt |
| Aktiviteler | Aktivitelerim, Takvim | Liste, Takvim |
| Kampanyalar | Kampanyalar | Liste, Kayıt |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Aşamalar, Kaynaklar, Kayıp nedenleri, Puanlama kuralları, Web formları (ekipler ve hedefler Satış'tadır) | Liste, Kayıt |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Komut | `CreateLead(data, source)` | web formu, portal, e-posta |
| Sorgu | `GetFollowUps(scope, ownerId?)` | takip listesi ve nedenleri |
| Komut | `LogContact(data)` | görüşme sonucu ve sonraki adım |
| Komut | `ConvertLeadToOpportunity(data)` | cari, kişi, fırsat ve istenirse teklif |
| Sorgu | `GetOpportunity(id)`, `ListOpenOpportunitiesByPartner(partnerId)` | contacts cari panelinde (genişleme noktası) |
| Olay | `crm.lead-created.v1`, `crm.lead-converted.v1` | |
| Olay | `crm.opportunity-stage-changed.v1` | eski/yeni aşama |
| Olay | `crm.opportunity-won.v1`, `crm.opportunity-lost.v1` | tutar, neden |
| Genişleme noktası | `contacts.partner-panel` (sağlar: açık fırsatlar ve son aktiviteler) | |

## İzinler

`crm.lead.read|create|update|delete|convert|import|export`, `crm.opportunity.read|create|update|delete|export`, `crm.activity.read|manage`, `crm.campaign.read|manage`, `crm.scoring-rule.*`, `crm.web-form.*`, `crm.report`, `crm.settings.manage`. Kayıt kuralları: "kendi adayları ve fırsatları", "ekibinin kayıtları" (ekip lideri), "tümü".

## Ayarlar

Aşamalar ve ekip bazında huni, aşamadan olasılık zorunluluğu, otomatik kazanma/kaybetme, sonraki adım kuralı, sessiz kalma süresi, yeni adayı arama süresi, puanlama ağırlıkları ve sıcak aday eşiği, aday atama kuralı (sırayla, bölgeye göre, elle), web formu alanları.

## Raporlar

Huni raporu (aşama bazında adet ve ağırlıklı gelir), dönüşüm oranları (aday → fırsat → kazanılan), kazanma/kaybetme analizi (neden, rakip), satış tahmini (beklenen kapanışa göre aylık ağırlıklı gelir), aktivite raporu (kişi, tür), kampanya getirisi (bütçe, kazanılan gelir), hedef gerçekleşme, ortalama satış döngüsü süresi.

## Bildirimler

Yeni aday atandı → sahip (toplu aktarmada tek özet); aktivitenin günü geldi → sahip; yeni aday süresinde aranmadı → sahip; kayıt sessiz kaldı → sahip; fırsat kapanış tarihi geçti → sahip; fırsat kazanıldı → ekip lideri; sahip değişti → eski ve yeni sahip.

## Türkiye'ye özgü

KVKK açık rıza ve aydınlatma kaydı (aday üzerinde), ticari elektronik ileti için İYS (İleti Yönetim Sistemi) onay durumu alanı; İYS entegrasyonu sonraki sürüm.

## Özel alanlar

Aday, fırsat, aktivite, kampanya.

## Kabul kriterleri

1. Var olan carinin e-posta adresiyle oluşturulan aday için mükerrer uyarısı çıkar.
2. Aday dönüştürüldüğünde prospect cari ve fırsat oluşur; ilk onaylı siparişte cari müşteri olur.
3. Fırsattan oluşturulan teklif kazanıldığında fırsat `won` olur; iki teklifli fırsatta yalnızca biri kaybedildiğinde fırsat açık kalır.
4. Kanban'da fırsat zorunlu alanı eksik bir aşamaya sürüklenince işlem reddedilir ve eksik alan gösterilir.
5. Huni raporundaki ağırlıklı gelir, açık fırsatların `expected_revenue × probability` toplamına eşittir.
6. "Kendi kayıtları" kuralına sahip kullanıcı başkasının fırsatını listede göremez ve doğrudan adresle açtığında 404 alır.
7. Takip listesi, günü gelen aramayı, aranmamış adayı ve sessiz kalan fırsatı nedeniyle gösterir; kapanan kayıt listede görünmez.
8. Adaydan teklife tek adımda geçilir; eksik alan varsa ne cari ne fırsat açılır.
9. Sorunlu satırı olan aday listesi aktarılmaz; kayıtlı aday ikinci kez açılmaz.

## Sürüm aşamaları

- **MVP:** Aday, fırsat, huni (kanban), aktivite, dönüştürme, sales'e teklif komutu ve teklif olaylarını dinleme.
- **v1.1:** Kampanyalar, ekipler ve hedefler, puanlama, web formu, satış tahmini raporu.
- **Sonra:** Pazarlama otomasyonu, İYS entegrasyonu, e-posta ve takvim senkronizasyonu (Microsoft 365, Google).
