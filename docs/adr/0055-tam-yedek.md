# ADR-0055: Zamanlanmış tam yedek

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Mimari Kitapçığı v2.1, Bölüm 6 ve 10

## Bağlam

Yedek yalnızca elle alınıyordu ve yalnızca veritabanını kapsıyordu. Yüklenen dosyalar veritabanının dışında, depoda durur; onlarsız geri
yüklenen kurulumda ekler ve belgeler açılmaz.

## Karar

- **Yedek bir dizindir:** `atlas.db` (`VACUUM INTO`), `files/` ve `manifest.json`. `.partial` adıyla hazırlanır, tamamlanınca adı değişir; yarım
  yedek listelenmez ve geri yüklenmez.
- **Değişmeyen dosya yeniden kopyalanmaz.** Dosya içeriği hiç değişmediğinden bir önceki yedekteki kopya sabit bağla (hard link) paylaşılır.
  Dosya sistemi desteklemiyorsa kopyalanır. Her yedek tek başına tamdır; eskisi silinince yenisi bozulmaz.
- **Her gece 02.00'de alınır** (`core.backup` işi, `ATLAS_BACKUP_CRON`); kapalı kalan sunucu açılınca kaçırdığı yedeği alır. En yeni 14
  otomatik yedek saklanır (`ATLAS_BACKUP_KEEP`); elle alınan yedekler silinmez.
- **Sorun görünür:** yedek 6 saatten çok gecikirse ya da kaydı olan bir dosya depoda yoksa sağlık durumu `degraded` olur.
- **Geri yükleme dosya silmez.** Yalnızca eksik ya da boyutu farklı dosyalar yazılır; güvenlik yedeğine dönülürse dosyaları yerindedir.

## Sonuçlar

- Varsayılan dizin sunucunun kendi diskindedir. Disk arızasına karşı `ATLAS_BACKUP_DIR` başka bir diske ya da ağ paylaşımına verilmelidir.
- `.env` yedeğe girmez: `APP_KEY` ve `ATLAS_FIELD_KEYS` olmadan şifreli alanlar okunamaz; ayrı ve güvenli bir yerde saklanmalıdır.
- Modül güncellemesinden önce alınan yedek yalnızca veritabanıdır (`.db`); `db:restore` ikisini de kabul eder.

## Değerlendirilen alternatifler

- **Tek arşiv dosyası (zip/tar):** her gece bütün dosyalar yeniden kopyalanır, tek dosyayı geri almak zorlaşır.
- **Doğrudan bulut depolama:** sağlayıcı ve kimlik bilgisi seçimi kuruluma aittir; dizin herhangi bir eşitleme aracıyla taşınabilir.
