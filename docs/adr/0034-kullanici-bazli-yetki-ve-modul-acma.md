# ADR-0034: Kullanıcı bazlı yetki ve modül açıp kapatma

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Mimari Kitapçığı v2.1, Bölüm 5.4, 8.6; ADR-0005, ADR-0008

## Bağlam

Yetki yalnızca rolden geliyordu; tek kişiye fazladan izin vermek ya da bir izni kapatmak için yeni rol açmak
gerekiyordu. Modüller yalnızca komut satırından açılıp kapatılabiliyordu.

## Karar

- **Etkin izin = (rollerin izinleri + kişiye verilenler) − kişiden alınanlar.** Kişiden alma her zaman üstündür.
  Kayıt yalnızca rolden farklı olan izin için tutulur; gerisi rol değişince değişir. Sistem yöneticisi kişi bazında
  kısıtlanmaz.
- **Yetki dağıtma hakkı kişiye modül seçilerek verilir** (`base_access_delegates`) ve yalnızca sistem yöneticisi verir.
  `base.access.manage` izni bu kayıttan doğar, rolle verilemez. Hakkı olan kendi yetkisini, sistem yöneticisini ve
  kendisine verilmeyen modülleri değiştiremez.
- **Modül açıp kapatma bütün şirketleri etkiler**; `base.module.manage` iznini yalnızca sistem yöneticisi verir. Açma
  zorunlu bağımlılıkları da kurup açar, kapatma ona bağlı modülleri de kapatır; veri silinmez. `base` kapatılamaz.
- **Etkisi yine yeniden başlatmadadır (ADR-0005).** `bin/server.ts` ve `bin/worker.ts` gözetmen altında çalışır; ekrandaki
  düğme süreci düzenli kapatır, gözetmen yeniden açar. Ayrı worker modül değişikliğini görünce kendisi yeniden başlar.

## Sonuçlar

- Yeniden başlatma birkaç saniye kesinti demektir; değişiklikler biriktirilip bir kez uygulanabilir.
- Bekleyen migration'ı olan modül ekrandan açılmaz: yükseltme yedek ister ve `modules:upgrade` ile yapılır.
- `base.role.manage` izni olan kullanıcı rol içeriğini eskisi gibi kendi şirketinde düzenler; dağıtma sınırı rollere uygulanmaz.

## Değerlendirilen alternatifler

- **Modülü çalışırken gizlemek:** anında olurdu; ama arka plan işleri ve olay aboneleri çalışmayı sürdürür, isteğe bağlı
  bağlı modüller yarım kalan çağrılarla hata verirdi.
- **Her kullanıcıya kişisel rol açmak:** tablo gerekmezdi; rol listesi kullanıcı sayısı kadar büyür, ortak rol değişince
  kişisel kopyalar geride kalırdı.
