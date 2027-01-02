# ADR-0077: Nakliyede ek ücretler, toplu fatura ve avans

- **Durum:** Öneri
- **Tarih:** 2027-01-01
- **Kaynak:** Modül Kitapçığı, `logistics`

## Bağlam

Gerçek taşımada navlundan başka para da döner: araç bekler, hamal tutulur, mal depoda günlerce kalır, iş iptal olur. Aynı müşterinin işleri tek faturada istenir; şoför ve nakliyeci yola çıkmadan avans alır. Bunlar sistemde yazılamadığı için kâr ve faturalar eksik kalıyordu.

## Karar

1. Müşteriye yansıtılan ek ücretler işte (JSON satırları), nakliyeciye ödenenler seferin giderinde tutulur. İkisi bağımsızdır: müşteriye 2.000 TL yansıtılıp nakliyeciye 1.500 TL ödenebilir.
2. Sefer giderinde "ödeyen" seçilir. Nakliyecinin faturasına girecek gider, fatura taslağına ve anlaşılan tutarla fark hesabına katılır; aynı para iki kez maliyet olmaz.
3. Toplu fatura yeni bir belge değildir: seçilen işler finansta tek taslak olur, her iş ve ücret ayrı satırdır. Fatura silinince ya da iptal edilince bütün işler yeniden bekler.
4. Fatura süresi yedi gündür (VUK 231/5). Ekran ay sonunu değil süreyi gösterir ve geçenleri işaretler; engellemez.
5. Parayı nakliye ödemez. Nakliyeciye avans cari hesaba avans ödemesi taslağı, şoföre avans ödeme talebi olarak finansa gider. Şoför avansı muhasebede 196 hesabına yazılır.

## Sonuçlar

- Şoförün iadesi ve avanstan yapılan harcamanın belgesi finansta ayrıca girilir; sefer yalnızca kalanı gösterir.
- Ayaklı işin ek ücreti ana iştedir; ayakların seferinde görünmez.

## Değerlendirilen alternatifler

- **Ek ücreti satış fiyatına katmak:** faturada ayrı görünmez, müşteri itirazında dayanak kalmazdı.
- **Avansı seferde ödeme olarak işlemek:** kasa ve cari finansın dışında değişirdi.
- Dynamics 365 de navlunun yanında ek ücretleri (accessorial charge) ayrı tutar.
