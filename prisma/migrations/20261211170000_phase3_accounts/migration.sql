-- 賞与の勘定科目
INSERT INTO "Account" ("id", "companyId", "code", "name", "type")
SELECT 'acc613_' || c."id", c."id", '613', '賞与', 'EXPENSE' FROM "Company" c
ON CONFLICT DO NOTHING;
