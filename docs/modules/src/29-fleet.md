# fleet · Filo

## Amaç ve kapsam

Şirket araçlarının, sürücülerin ve araç giderlerinin takibini yapar. Kapsam:

- Araç kartı: plaka, marka, model, yıl, şasi ve motor no, ruhsat bilgileri, mülkiyet (öz mal, kiralık, leasing), kiralama sözleşmesi ve bitişi, sabit kıymet referansı, atanmış sürücü ve departman.
- Sürücü ataması ve geçmişi; ehliyet sınıfı ve geçerliliği (hr belge bilgisinden okunur, yoksa burada).
- Kilometre ve yakıt kaydı: yakıt alımı (litre, tutar, istasyon, km), yakıt kartı ekstresi içe aktarma, ortalama tüketim.
- Yasal ve periyodik takip: muayene (TÜVTÜRK), trafik sigortası, kasko, MTV taksitleri, egzoz emisyon; hatırlatıcılar.
- Bakım ve servis kayıtları (km veya tarih bazlı periyodik bakım), lastik değişimi.
- Hasar ve kaza kaydı; trafik cezası kaydı ve sürücüye yansıtma.
- Araç gider raporu (km başı maliyet).

## Kapsam dışı

- Rota optimizasyonu ve sevkiyat planlama: sonraki sürüm (stock sevk ile).
- Araç takip (GPS) entegrasyonu: sonraki sürüm.

## Bağımlılıklar

Zorunlu: `base`. Opsiyonel: `hr`, `assets`, `finance`. Komut verdiği: `finance` (`CreateVendorBillDraft`, yakıt ve servis faturası). Dinlediği olay yoktur.

## Varlıklar

| Tablo | Açıklama | Önemli alanlar |
|---|---|---|
| **`fleet_vehicles`** | Araç | `plate`, `brand`, `model`, `year`, `vin`, `engine_no`, `fuel_type`, `ownership` (`owned`, `rented`, `leasing`), `lessor_partner_id`, `contract_end`, `monthly_rent`, `asset_ref`, `driver_employee_ref`, `department_ref`, `odometer`, `status` (`active`, `in_service`, `inactive`, `sold`) |
| `fleet_assignments` | Sürücü geçmişi | `vehicle_id`, `driver_ref`, `from`, `to`, `start_km`, `end_km` |
| `fleet_fuel_logs` | Yakıt | `vehicle_id`, `date`, `liters`, `amount`, `odometer`, `station`, `card_no`, `bill_ref` |
| `fleet_odometer_logs` | Km okuma | `vehicle_id`, `date`, `value`, `source` |
| `fleet_compliance` | Yasal takip | `vehicle_id`, `type` (`inspection`, `traffic_insurance`, `casco`, `mtv`, `emission`), `valid_from`, `valid_to`, `policy_no`, `insurer`, `amount`, `document_file_id` |
| `fleet_services` | Servis | `vehicle_id`, `date`, `odometer`, `type`, `vendor_partner_id`, `cost`, `description`, `next_due_km`, `next_due_date`, `bill_ref` |
| `fleet_incidents` | Hasar/ceza | `vehicle_id`, `date`, `type` (`accident`, `damage`, `fine`), `driver_ref`, `amount`, `charged_to_driver`, `description`, `documents` |

## Durum makinesi

Araç: `active` ↔ `in_service` → `inactive` → `sold`. Kayıtlar (yakıt, servis) belge değildir; yalnızca silme yetkisi kısıtlıdır.

## İş kuralları

1. Km okuması bir önceki okumadan küçük olamaz (sayaç değişimi ayrı işlemle).
2. Ortalama tüketim iki dolum arasındaki km ve litre ile hesaplanır (tam dolum işaretli kayıtlar arasında).
3. Yasal takip bitişine 30, 15 ve 1 gün kala hatırlatma gider; süresi dolmuş muayene veya trafik sigortası olan araç çalışma alanında kırmızı görünür.
4. Yakıt kartı ekstresi plakaya göre araçla eşleşir; eşleşmeyen satır bekleyen listede kalır.
5. Servis ve yakıt faturası finance kuruluysa `CreateVendorBillDraft` ile taslak açılır; masraf merkezi aracın departmanından gelir.
6. Trafik cezası sürücüye yansıtılıyorsa bordroya kesinti olarak eklenmesi için bilgi verilir (payroll değişken girişine elle; fleet payroll'a bağımlı değildir).
7. Sürücü ataması değişince yeni atamanın başlangıç km'si zorunludur.

## Ekranlar ve menü

Modül seçicide **Filo** adıyla görünür.

| Menü grubu | Sayfa | Kalıp |
|---|---|---|
| — | Filo çalışma alanı (süresi dolacak muayene ve sigortalar, servisi yaklaşan araçlar, bu ay yakıt gideri, eşleşmeyen yakıt satırları) | Çalışma alanı |
| Araçlar | Araçlar, Sürücü atamaları | Liste, Kayıt (sekmeler: Genel, Yakıt, Servis, Yasal, Hasar ve ceza) |
| Kayıtlar | Yakıt kayıtları, Yakıt kartı ekstresi, Servisler, Hasar ve cezalar | Liste |
| Raporlar | Bölüm "Raporlar" | Rapor |
| Kurulum | Araç markaları ve modelleri, Servis türleri | Liste |

## Sözleşmeler

| Tür | Ad | Açıklama |
|---|---|---|
| Sorgu | `GetVehicle(plate)`, `ListActiveVehicles()` | fleet'e bağımlı modüller ve dış kullanım; stock fleet'i bilmez, sevk ekranındaki plaka serbest metindir |
| Olay | `fleet.compliance-expiring.v1` | araç, tür, bitiş |
| Olay | `fleet.incident-recorded.v1` | |

## İzinler

`fleet.vehicle.read|manage`, `fleet.log.create|read`, `fleet.compliance.manage`, `fleet.incident.manage`, `fleet.report`, `fleet.settings.manage`. Kayıt kuralı: "bana atanmış araç" (sürücü kendi yakıt ve km kaydını girer).

## Ayarlar

Hatırlatma gün sayıları, tam dolum zorunluluğu, yakıt kartı ekstre biçimi, varsayılan masraf merkezi kaynağı.

## Raporlar

Araç bazında gider (yakıt, servis, kira, sigorta, MTV), km başı maliyet, yakıt tüketimi ve sapma, yasal takip durumu, hasar ve ceza raporu, sürücü bazında kullanım.

## Bildirimler

Yasal takip bitiyor → filo sorumlusu ve sürücü; servis zamanı geldi → filo sorumlusu; anormal yakıt tüketimi (ortalamanın %20 üstü) → filo sorumlusu.

## Türkiye'ye özgü

TÜVTÜRK muayene periyotları, zorunlu trafik sigortası, MTV taksitleri (Ocak ve Temmuz), binek otomobil gider kısıtlaması (gider yazılabilecek oran ve kira sınırı parametre, finance/accounting raporlamasında).

## Özel alanlar

Araç.

## Kabul kriterleri

1. Önceki okumadan küçük km girilemez.
2. Trafik sigortasının bitmesine 30 gün kala hatırlatma gider.
3. 600 km'de 42 litre tüketen aracın ortalaması 7,0 L/100 km'dir.
4. Yakıt kartı ekstresindeki plaka eşleşmezse satır bekleyen listede kalır.

## Sürüm aşamaları

- **MVP (Sonraya katmanında):** Araç, sürücü ataması, yakıt ve km, yasal takip ve hatırlatma, servis kaydı.
- **v1.1:** Yakıt kartı ekstresi, hasar ve ceza, finance faturası, maliyet raporları.
- **Sonra:** GPS entegrasyonu, rota planlama.
