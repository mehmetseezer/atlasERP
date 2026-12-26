-- hr · Masraf talepleri: yeni alanlar (üreten: atlas make:entity --update)
ALTER TABLE hr_expenses ADD COLUMN payment_no TEXT NOT NULL DEFAULT '';
