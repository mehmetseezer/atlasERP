# ADR-0026: Bakım planının hedefi ve iş emri açması

- **Durum:** Öneri
- **Tarih:** 2026-12-25
- **Kaynak:** Modül Kitapçığı 27 (Bakım), kabul kriterleri 1 ve 2; D365 Asset Management (Time ve Counter plan satırları)

## Bağlam

Plan ya takvime ya sayaca bağlıdır. Sonraki hedefin neye göre sayılacağı, erken ya da geç biten bakımda ve iptalde ne
olacağı kitapçıkta açık değildir. Sayaç cihazı değişince gösterge sıfırlanır.

## Karar

- Plan sonraki hedefini kendi üzerinde tutar (`next_due_on`, `next_due_meter`). Hedef yalnızca iş emri bitince ya da iptal
  edilince ilerler. Bir planın aynı anda tek açık iş emri olur; bu yüzden zamanlayıcı kaç kez çalışırsa çalışsın yenisi açılmaz.
- Sayım temeli ayardır, D365'teki iki seçenekle aynıdır: son bakımın bitişinden (varsayılan) ya da plan tarihinden.
- İptal o hedefi atlar, sonraki hedefe geçilir.
- Takvim planını günlük iş açar (`ATLAS_MAINTENANCE_PLAN_CRON`, varsayılan `30 5 * * *`), ayardaki gün kadar önce. Sayaç
  planı eşiği okuma kaydedilirken denetlenir; sonucu kullanıcı hemen görür.
- Eşik göstergeyle değil toplam çalışmayla karşılaştırılır. "Sayaç değişti" işaretli okuma toplamı düşürmez.
- Yalnızca son okuma düzeltilir ya da silinir; önceki toplamlar değişmez.

## Sonuçlar

- İş emri uzun süre açık kalırsa plan ilerlemez ve gecikme "Geciken bakım" kutusunda görünür. Biriken iş emirleri oluşmaz.
- İleri tarihli bakım listesi yoktur; takvim yalnızca açılmış iş emirlerini gösterir.

## Değerlendirilen alternatifler

- **İleri tarihli hedefleri kayıt olarak açmak (D365 bakım çizelgesi):** kapasite planlaması için gerekir. Bu sürümde kapasite
  planlaması yoktur; bitişten sayımda ileri kayıtlar her bakımda yeniden yazılırdı.
