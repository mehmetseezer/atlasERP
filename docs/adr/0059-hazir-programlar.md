# ADR-0059: Hazır programlar ve tek adımda program üretme

- **Durum:** Öneri
- **Tarih:** 2026-12-26
- **Kaynak:** Modül Kitapçığı 02 · Module builder

## Bağlam

Oluşturucu her kayıt türünü ayrı üretiyordu. Üç bağlı tablolu bir program için modül açmak, her tabloyu doğru sırayla tasarlamak ve
panelleri elle bağlamak gerekiyordu.

## Karar

- **Program, bir modül ile bağlı kayıt türlerinin tanımıdır.** Üretim geçici bir kökte sırayla yapılır, sonuç tek plan olarak döner;
  önizleme, özet denetimi ve yazma var olan yoldan geçer.
- **Kayıt türleri bağlantı sırasına dizilir.** Döngüyle bağlı kayıtlar reddedilir.
- **Hazır programlar kaynak koddaki tanımlardır** (`packages/cli/templates/programs`) ve testte hepsi üretilip çalıştırılır.
- **Sihirbazdaki düz yazı tarayıcıda tanıma çevrilir.** Sunucu yalnızca tanımı alır ve komut satırıyla aynı denetimden geçirir.

## Sonuçlar

- Üretilen program sıradan bir modüldür; her parçası düzenleyicide ve kodda değiştirilir.
- Hazır program değişince ondan üretilmiş modüller değişmez.

## Değerlendirilen alternatifler

- **Tanımları çalışırken yorumlamak:** yeniden başlatma gerekmezdi, ama modül sınırı, migration ve tip denetimi kaybolurdu (ADR-0014).
