-- 店内飲食（軽減税率の対象外）の印
ALTER TABLE "PosSaleLine" ADD COLUMN "eatIn" BOOLEAN NOT NULL DEFAULT false;
