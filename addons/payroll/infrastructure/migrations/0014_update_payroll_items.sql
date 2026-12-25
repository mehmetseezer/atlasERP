-- payroll · Kesinti türünün muhasebe karşılığı serbest metin yerine seçim listesidir (ADR-0032).
ALTER TABLE payroll_items ADD COLUMN next_role TEXT;
UPDATE payroll_items SET next_role = COALESCE(tax_relief, 'other') WHERE kind = 'deduction';
ALTER TABLE payroll_items DROP COLUMN account_role;
ALTER TABLE payroll_items RENAME COLUMN next_role TO account_role;
