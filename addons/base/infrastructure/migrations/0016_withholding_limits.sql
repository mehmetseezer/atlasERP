-- Kısmi KDV tevkifatında alt sınır (KDV Genel Uygulama Tebliği I/C-2.1.3.4.1): KDV dahil bedeli
-- sınırı aşmayan işlemde tevkifat yapılmaz. 1 Mart 2024'ten beri sınır, o yılın VUK 232 fatura
-- düzenleme haddidir (50 seri no.lu tebliğ) ve her yıl VUK genel tebliğiyle değişir.
CREATE TABLE base_withholding_limits (
  valid_from TEXT PRIMARY KEY NOT NULL,
  amount TEXT NOT NULL
);

INSERT INTO base_withholding_limits (valid_from, amount) VALUES
  ('2021-03-01', '2000.00'),
  ('2024-03-01', '6900.00'),
  ('2025-01-01', '9900.00'),
  ('2026-01-01', '12000.00');
