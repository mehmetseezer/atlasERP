-- payroll · Kıdem ve ihbar hesabı: yeni alanlar (üreten: atlas make:entity --update)
ALTER TABLE payroll_terminations ADD COLUMN sgk_base TEXT;
ALTER TABLE payroll_terminations ADD COLUMN sgk_employer TEXT;
