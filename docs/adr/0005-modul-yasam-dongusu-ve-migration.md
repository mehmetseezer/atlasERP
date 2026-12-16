# ADR-0005: Modül yaşam döngüsü ve migration

- **Durum:** Kabul edildi
- **Tarih:** 2026-12-16
- **Kaynak:** Mimari Kitapçığı v2.1 — Bölüm 1.2, 5.3–5.6, 14.6

## Bağlam

Modüller manifest ile keşfedilir; çalışma anında modül yükleme (hot loading) ilk sürümün
kapsamı dışındadır. Geliştirme hızı ile üretimdeki güvenli güncelleme farklı ihtiyaçlardır.

## Karar

- **İki durum ekseni:** Runtime durumu (DISCOVERED → VALIDATED → RESOLVED → REGISTERED →
  BOOTING → READY → STOPPING → STOPPED, hata halinde FAILED) her başlangıçta hesaplanır;
  kurulum durumu (NOT_INSTALLED → INSTALLED → ENABLED ↔ DISABLED → UNINSTALLED)
  veritabanında kalıcıdır. Yalnızca ENABLED modüller runtime'a alınır.
- **Rolling restart kalıcı modeldir:** install / enable / disable / upgrade etkisi kontrollü
  restart ile uygulanır: migrate → asset build → yeni süreç → health check → trafik devri →
  eski süreç drain.
- **hot-hook yalnızca geliştirmededir:** Sınır dosyalarda (controller, middleware) modül
  yeniden yüklenir, yan etkili dosyalarda süreç yeniden başlar. Üretim kararını değiştirmez.
- **Migration:** Modül bazlı geçmiş `core_migrations`'ta; bağımlılık grafiğinin topolojik
  sırasıyla çalışır; üretimde yalnızca ileri yönlü; başka modülün tablosuna dokunan migration
  yasak; her migration taşınabilirlik kontrolünden geçer.
- **Veri varsayılan olarak korunur:** uninstall veriyi silmez; silme `--purge-data` + yedek + onay ister.
- **Hata politikası:** Zorunlu modül FAILED → uygulama READY olmaz. Opsiyonel modül FAILED →
  modül ve ona required bağlı modüller devre dışı, health check `degraded`.

## Sonuçlar

- Üretimde modül değişikliği her zaman bir restart demektir; süreç izolasyonuna "terfi" etmez.

## Değerlendirilen alternatifler

- Çalışma anında modül yükleme/boşaltma: durum tutarlılığı ve güvenlik riski (kapsam dışı).
