# ADR-0074: Stok malın sahibini bilir; nakliye depodan kayıt ister

- **Durum:** Öneri
- **Tarih:** 2027-01-01
- **Kaynak:** Modül Kitapçığı, `stock` ve `logistics`

## Bağlam

Lojistik firması müşterinin malını kendi deposunda tutar. Stok yalnızca şirketin malını bildiği için bu mal depoya alınırsa stok değerine eklenir, satılabilir görünür ve sipariş önerisini bozar. Nakliye de yük depoya girip çıkarken depoda kayıt açmıyordu.

## Karar

1. Miktar, hareket, rezervasyon, transfer ve sayım satırı isteğe bağlı bir mal sahibi (`owner_id`, cari) taşır. Boşsa mal şirketindir; eski kayıtlar ve davranış değişmez.
2. Sahipli malın maliyeti sıfırdır ve değerleme kaydı oluşmaz. Satılabilir miktar, sipariş önerisi, analiz raporları ve düşük stok uyarısı yalnızca şirketin malını sayar. Lokasyon, lot, son kullanma ve sayım ekranları fiziksel malın tümünü sahibiyle gösterir.
3. Her çıkış yalnızca kendi sahibinin malından karşılanır. Sahipli mal, eksi stok açık olsa da eksiye düşmez.
4. Sahipli mal şirketin kalite planına girmez ve sevkinde e-İrsaliye kendiliğinden düzenlenmez; gerekirse transfer ekranından elle düzenlenir.
5. Stok nakliyeyi bilmez. Nakliye, yük depoya girecek ya da depodan çıkacaksa stoktan mal kabul ya da sevk emri açmasını ister. Gelen ve çıkan miktarı depo kendi ekranında onaylar.

## Sonuçlar

- Hangi müşterinin depoda ne kadar malı olduğu stok durumundan görülür.
- Mal sahibinin değişmesi (müşterinin malını satın almak gibi) ayrı bir fiş ister; bu dilimde yoktur.
- Depolama ücreti ve müşteri bazında tarife stokun değil, sonraki bir nakliye diliminin işidir.

## Değerlendirilen alternatifler

- **Müşteri malını ayrı bir modülde tutmak:** lokasyon, lot, sayım, toplama ve transfer ikinci kez yazılır; aynı raftaki mal iki yerden izlenirdi.
- **Müşteri başına ayrı depo açmak:** aynı raf paylaşılamaz ve mal yine stok değerine girerdi.
- Dynamics 365 de tek stokta ayrı bir sahip boyutu (Owner) tutar; başkasının malı teslim alınınca muhasebe kaydı oluşmaz.
