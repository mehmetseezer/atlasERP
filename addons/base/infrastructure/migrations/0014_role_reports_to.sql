-- GetManagerOf (Modül Kitapçığı base · Sözleşmeler): hr kurulu değilken yönetici "rol kuralından"
-- bulunur. Bir rol, bağlı olduğu (üst) rolü gösterir; kullanıcının yöneticisi, kendi rollerinin üst
-- rolünü taşıyan etkin kullanıcıdır.
ALTER TABLE base_roles ADD COLUMN reports_to_role_id TEXT;
